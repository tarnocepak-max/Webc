-- ==============================================================================
-- Migration 027: Enterprise Resumable Bulk Operation Jobs & Query Indexes
-- Target: PostgreSQL / Supabase (Production Compatibility Audited)
--
-- Design & Security Guarantees:
--   1. Strictly additive & idempotent (IF NOT EXISTS, OR REPLACE). Never drops,
--      truncates, or alters existing production work_orders rows.
--   2. Custom Authentication compatible: public.users.id is TEXT (no auth.uid(),
--      no UUID casts). All tables locked to Express service_role only.
--   3. Concurrency-safe batch claiming using FOR UPDATE SKIP LOCKED + lease TTL
--      recovery (lock_expires_at) for Vercel 30s serverless invocations.
--   4. Atomic item-level checkpointing & counter reconciliation so HTTP 504
--      mid-chunk never loses progress or replays succeeded items on retry.
--   5. Evidence-backed partial/keyset indexes for work_orders export, import batch
--      prefix lookup, and reschedule lineage lookups.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Evidence-backed additive indexes on public.work_orders
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_work_orders_active_keyset
  ON public.work_orders (created_at DESC, id ASC)
  WHERE COALESCE(is_deleted, false) = false
    AND COALESCE(is_archived, false) = false;

CREATE INDEX IF NOT EXISTS idx_work_orders_import_batch_pattern
  ON public.work_orders (import_batch_id text_pattern_ops)
  WHERE COALESCE(is_deleted, false) = false
    AND COALESCE(is_archived, false) = false
    AND import_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_work_orders_rescheduled_from
  ON public.work_orders ((payload->>'rescheduledFromWoId'))
  WHERE COALESCE(is_deleted, false) = false
    AND payload ? 'rescheduledFromWoId';

CREATE INDEX IF NOT EXISTS idx_work_orders_wo_number_active
  ON public.work_orders (wo_number)
  WHERE COALESCE(is_deleted, false) = false;

-- ------------------------------------------------------------------------------
-- 2. Master Job Table: public.bulk_operation_jobs
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bulk_operation_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL
    CHECK (job_type IN (
      'bulk_reschedule',
      'overdue_import_reschedule',
      'bulk_soft_delete',
      'import_purge',
      'bulk_verify',
      'bulk_approve',
      'bulk_reassign'
    )),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN (
      'queued',
      'processing',
      'completed',
      'completed_with_errors',
      'failed',
      'cancelled'
    )),
  fingerprint TEXT,
  idempotency_key TEXT,
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  contractor_scope TEXT,
  contractor_id_scope TEXT,
  area_scope TEXT,
  chunk_size INTEGER NOT NULL DEFAULT 25
    CHECK (chunk_size >= 1 AND chunk_size <= 500),
  total_items INTEGER NOT NULL DEFAULT 0 CHECK (total_items >= 0),
  processed_items INTEGER NOT NULL DEFAULT 0 CHECK (processed_items >= 0),
  succeeded_items INTEGER NOT NULL DEFAULT 0 CHECK (succeeded_items >= 0),
  failed_items INTEGER NOT NULL DEFAULT 0 CHECK (failed_items >= 0),
  skipped_items INTEGER NOT NULL DEFAULT 0 CHECK (skipped_items >= 0),
  total_batches INTEGER NOT NULL DEFAULT 0 CHECK (total_batches >= 0),
  completed_batches INTEGER NOT NULL DEFAULT 0 CHECK (completed_batches >= 0),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  params JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(params) = 'object'),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(summary) = 'object'),
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_bulk_op_jobs_owner_status
  ON public.bulk_operation_jobs (created_by_id, job_type, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_bulk_op_jobs_type_status_updated
  ON public.bulk_operation_jobs (job_type, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_bulk_op_jobs_fingerprint_active
  ON public.bulk_operation_jobs (fingerprint, job_type, updated_at DESC)
  WHERE status IN ('queued', 'processing');

CREATE INDEX IF NOT EXISTS idx_bulk_op_jobs_idem_key
  ON public.bulk_operation_jobs (created_by_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 3. Chunk/Batch Table: public.bulk_operation_batches (lease locking)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bulk_operation_batches (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES public.bulk_operation_jobs(id) ON DELETE CASCADE,
  batch_number INTEGER NOT NULL CHECK (batch_number >= 1),
  item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  processed_count INTEGER NOT NULL DEFAULT 0 CHECK (processed_count >= 0),
  succeeded_count INTEGER NOT NULL DEFAULT 0 CHECK (succeeded_count >= 0),
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  duration_ms INTEGER,
  error_code TEXT,
  error_message TEXT,
  locked_by TEXT,
  locked_at TIMESTAMPTZ,
  lock_expires_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bulk_operation_batches_job_batch UNIQUE (job_id, batch_number)
);

CREATE INDEX IF NOT EXISTS idx_bulk_op_batches_claim
  ON public.bulk_operation_batches (job_id, status, lock_expires_at, batch_number);

-- ------------------------------------------------------------------------------
-- 4. Per-Item State & Idempotency Table: public.bulk_operation_items
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bulk_operation_items (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES public.bulk_operation_jobs(id) ON DELETE CASCADE,
  batch_number INTEGER NOT NULL CHECK (batch_number >= 1),
  item_index INTEGER NOT NULL CHECK (item_index >= 0),
  target_id TEXT NOT NULL,
  wo_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending',
      'processing',
      'succeeded',
      'failed',
      'skipped',
      'ineligible',
      'cancelled'
    )),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  result_code TEXT,
  result_message TEXT,
  input_payload JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(input_payload) = 'object'),
  result_payload JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(result_payload) = 'object'),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bulk_operation_items_job_idx UNIQUE (job_id, item_index)
);

CREATE INDEX IF NOT EXISTS idx_bulk_op_items_job_batch_status
  ON public.bulk_operation_items (job_id, batch_number, status, item_index);

CREATE INDEX IF NOT EXISTS idx_bulk_op_items_job_status
  ON public.bulk_operation_items (job_id, status, item_index);

CREATE INDEX IF NOT EXISTS idx_bulk_op_items_target
  ON public.bulk_operation_items (job_id, target_id);

-- ------------------------------------------------------------------------------
-- 5. Updated-At Trigger Support (reuses morajaws_set_updated_at if present)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_bulk_op_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bulk_op_jobs_updated_at ON public.bulk_operation_jobs;
DROP TRIGGER IF EXISTS trg_bulk_op_batches_updated_at ON public.bulk_operation_batches;
DROP TRIGGER IF EXISTS trg_bulk_op_items_updated_at ON public.bulk_operation_items;

DO $$
BEGIN
  IF to_regprocedure('public.morajaws_set_updated_at()') IS NOT NULL THEN
    CREATE TRIGGER trg_bulk_op_jobs_updated_at
      BEFORE UPDATE ON public.bulk_operation_jobs
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();
    CREATE TRIGGER trg_bulk_op_batches_updated_at
      BEFORE UPDATE ON public.bulk_operation_batches
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();
    CREATE TRIGGER trg_bulk_op_items_updated_at
      BEFORE UPDATE ON public.bulk_operation_items
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();
  ELSE
    CREATE TRIGGER trg_bulk_op_jobs_updated_at
      BEFORE UPDATE ON public.bulk_operation_jobs
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_bulk_op_set_updated_at();
    CREATE TRIGGER trg_bulk_op_batches_updated_at
      BEFORE UPDATE ON public.bulk_operation_batches
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_bulk_op_set_updated_at();
    CREATE TRIGGER trg_bulk_op_items_updated_at
      BEFORE UPDATE ON public.bulk_operation_items
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_bulk_op_set_updated_at();
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 6. Concurrency-Safe Atomic RPCs (FOR UPDATE SKIP LOCKED + Lease TTL)
-- ------------------------------------------------------------------------------

-- 6a. Claim next pending or expired-lease batch for a job
CREATE OR REPLACE FUNCTION public.morajaws_claim_bulk_operation_batch(
  p_job_id TEXT,
  p_worker_id TEXT,
  p_lease_seconds INTEGER DEFAULT 45,
  p_allow_reclaim_expired BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lease_secs INTEGER := GREATEST(10, LEAST(180, COALESCE(p_lease_seconds, 45)));
  v_job public.bulk_operation_jobs%ROWTYPE;
  v_batch public.bulk_operation_batches%ROWTYPE;
  v_items JSONB := '[]'::jsonb;
  v_has_active_lock BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_job
  FROM public.bulk_operation_jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BULK_JOB_NOT_FOUND: %', p_job_id;
  END IF;

  IF v_job.status IN ('completed', 'completed_with_errors', 'failed', 'cancelled') THEN
    RETURN jsonb_build_object(
      'claimed', FALSE,
      'conflict', FALSE,
      'reason', 'JOB_TERMINAL',
      'job', to_jsonb(v_job),
      'batch', NULL,
      'items', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_batch
  FROM public.bulk_operation_batches
  WHERE job_id = p_job_id
    AND (
      status = 'pending'
      OR (
        p_allow_reclaim_expired = TRUE
        AND status = 'processing'
        AND (lock_expires_at IS NULL OR lock_expires_at < v_now)
      )
    )
  ORDER BY batch_number ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.bulk_operation_batches
      WHERE job_id = p_job_id
        AND status = 'processing'
        AND lock_expires_at >= v_now
    ) INTO v_has_active_lock;

    RETURN jsonb_build_object(
      'claimed', FALSE,
      'conflict', v_has_active_lock,
      'reason', CASE WHEN v_has_active_lock THEN 'BATCH_LOCKED_BY_OTHER_WORKER' ELSE 'NO_PENDING_BATCHES' END,
      'job', to_jsonb(v_job),
      'batch', NULL,
      'items', '[]'::jsonb
    );
  END IF;

  UPDATE public.bulk_operation_batches
  SET
    status = 'processing',
    locked_by = p_worker_id,
    locked_at = v_now,
    lock_expires_at = v_now + make_interval(secs => v_lease_secs),
    started_at = COALESCE(started_at, v_now),
    updated_at = v_now
  WHERE id = v_batch.id
  RETURNING * INTO v_batch;

  UPDATE public.bulk_operation_jobs
  SET
    status = CASE WHEN status = 'queued' THEN 'processing' ELSE status END,
    started_at = COALESCE(started_at, v_now),
    updated_at = v_now
  WHERE id = p_job_id
  RETURNING * INTO v_job;

  SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.item_index ASC), '[]'::jsonb)
  INTO v_items
  FROM public.bulk_operation_items i
  WHERE i.job_id = p_job_id
    AND i.batch_number = v_batch.batch_number
    AND i.status IN ('pending', 'processing');

  RETURN jsonb_build_object(
    'claimed', TRUE,
    'conflict', FALSE,
    'job', to_jsonb(v_job),
    'batch', to_jsonb(v_batch),
    'items', v_items
  );
END;
$$;

-- 6b. Atomically commit item checkpoints & batch summary with lock ownership check
CREATE OR REPLACE FUNCTION public.morajaws_commit_bulk_operation_batch(
  p_job_id TEXT,
  p_batch_number INTEGER,
  p_worker_id TEXT,
  p_item_results JSONB DEFAULT '[]'::jsonb,
  p_duration_ms INTEGER DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_job public.bulk_operation_jobs%ROWTYPE;
  v_batch public.bulk_operation_batches%ROWTYPE;
  v_elem JSONB;
  v_item_index INTEGER;
  v_item_status TEXT;
  v_batch_total INTEGER := 0;
  v_batch_proc INTEGER := 0;
  v_batch_succ INTEGER := 0;
  v_batch_fail INTEGER := 0;
  v_batch_skip INTEGER := 0;
  v_batch_pending INTEGER := 0;
  v_job_proc INTEGER := 0;
  v_job_succ INTEGER := 0;
  v_job_fail INTEGER := 0;
  v_job_skip INTEGER := 0;
  v_completed_batches INTEGER := 0;
  v_pending_batches INTEGER := 0;
  v_next_job_status TEXT;
  v_completed_at TIMESTAMPTZ := NULL;
BEGIN
  SELECT * INTO v_job
  FROM public.bulk_operation_jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BULK_JOB_NOT_FOUND: %', p_job_id;
  END IF;

  SELECT * INTO v_batch
  FROM public.bulk_operation_batches
  WHERE job_id = p_job_id
    AND batch_number = p_batch_number
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BULK_BATCH_NOT_FOUND: % #%', p_job_id, p_batch_number;
  END IF;

  IF v_batch.status = 'completed' THEN
    RETURN jsonb_build_object(
      'job', to_jsonb(v_job),
      'batch', to_jsonb(v_batch),
      'idempotent', TRUE
    );
  END IF;

  IF v_batch.status <> 'processing' OR v_batch.locked_by IS DISTINCT FROM p_worker_id THEN
    RAISE EXCEPTION 'BULK_BATCH_LOCK_LOST: Lock batch #% sudah kedaluwarsa atau dipegang worker lain.', p_batch_number;
  END IF;

  IF p_item_results IS NOT NULL AND jsonb_typeof(p_item_results) = 'array' THEN
    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_item_results)
    LOOP
      v_item_index := (v_elem->>'itemIndex')::INTEGER;
      v_item_status := COALESCE(NULLIF(btrim(v_elem->>'status'), ''), 'failed');
      IF v_item_status NOT IN ('pending', 'processing', 'succeeded', 'failed', 'skipped', 'ineligible', 'cancelled') THEN
        v_item_status := 'failed';
      END IF;

      UPDATE public.bulk_operation_items
      SET
        status = CASE
          WHEN status IN ('succeeded', 'skipped', 'ineligible') THEN status
          ELSE v_item_status
        END,
        attempt_count = attempt_count + 1,
        result_code = COALESCE(NULLIF(v_elem->>'code', ''), result_code),
        result_message = COALESCE(NULLIF(v_elem->>'message', ''), result_message),
        result_payload = COALESCE(v_elem->'resultPayload', result_payload),
        wo_number = COALESCE(NULLIF(v_elem->>'woNumber', ''), wo_number),
        processed_at = CASE WHEN v_item_status IN ('succeeded', 'failed', 'skipped', 'ineligible', 'cancelled') THEN COALESCE(processed_at, v_now) ELSE processed_at END,
        updated_at = v_now
      WHERE job_id = p_job_id
        AND batch_number = p_batch_number
        AND item_index = v_item_index;
    END LOOP;
  END IF;

  SELECT
    COUNT(*)::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('succeeded', 'failed', 'skipped', 'ineligible', 'cancelled'))::INTEGER,
    COUNT(*) FILTER (WHERE status = 'succeeded')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'failed')::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('skipped', 'ineligible'))::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('pending', 'processing'))::INTEGER
  INTO v_batch_total, v_batch_proc, v_batch_succ, v_batch_fail, v_batch_skip, v_batch_pending
  FROM public.bulk_operation_items
  WHERE job_id = p_job_id
    AND batch_number = p_batch_number;

  UPDATE public.bulk_operation_batches
  SET
    status = CASE
      WHEN v_batch_pending > 0 THEN 'pending'
      ELSE 'completed'
    END,
    processed_count = v_batch_proc,
    succeeded_count = v_batch_succ,
    failed_count = v_batch_fail,
    skipped_count = v_batch_skip,
    duration_ms = GREATEST(1, COALESCE(p_duration_ms, 1)),
    locked_by = NULL,
    locked_at = NULL,
    lock_expires_at = NULL,
    completed_at = CASE WHEN v_batch_pending = 0 THEN COALESCE(completed_at, v_now) ELSE NULL END,
    updated_at = v_now
  WHERE id = v_batch.id
  RETURNING * INTO v_batch;

  SELECT
    COUNT(*) FILTER (WHERE status IN ('succeeded', 'failed', 'skipped', 'ineligible', 'cancelled'))::INTEGER,
    COUNT(*) FILTER (WHERE status = 'succeeded')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'failed')::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('skipped', 'ineligible'))::INTEGER
  INTO v_job_proc, v_job_succ, v_job_fail, v_job_skip
  FROM public.bulk_operation_items
  WHERE job_id = p_job_id;

  SELECT
    COUNT(*) FILTER (WHERE status = 'completed')::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('pending', 'processing'))::INTEGER
  INTO v_completed_batches, v_pending_batches
  FROM public.bulk_operation_batches
  WHERE job_id = p_job_id;

  IF v_job.status = 'cancelled' THEN
    v_next_job_status := 'cancelled';
    v_completed_at := v_job.completed_at;
  ELSIF v_pending_batches = 0 THEN
    v_completed_at := COALESCE(v_job.completed_at, v_now);
    IF v_job_fail > 0 AND v_job_succ = 0 AND v_job_skip = 0 THEN
      v_next_job_status := 'failed';
    ELSIF v_job_fail > 0 THEN
      v_next_job_status := 'completed_with_errors';
    ELSE
      v_next_job_status := 'completed';
    END IF;
  ELSE
    v_next_job_status := 'processing';
  END IF;

  UPDATE public.bulk_operation_jobs
  SET
    processed_items = v_job_proc,
    succeeded_items = v_job_succ,
    failed_items = v_job_fail,
    skipped_items = v_job_skip,
    completed_batches = v_completed_batches,
    status = v_next_job_status,
    completed_at = v_completed_at,
    updated_at = v_now
  WHERE id = p_job_id
  RETURNING * INTO v_job;

  RETURN jsonb_build_object(
    'job', to_jsonb(v_job),
    'batch', to_jsonb(v_batch),
    'hasMorePending', (v_pending_batches > 0),
    'idempotent', FALSE
  );
END;
$$;

-- 6c. Retry strictly FAILED items only (never replays succeeded or skipped items)
CREATE OR REPLACE FUNCTION public.morajaws_retry_failed_bulk_operation_items(p_job_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_job public.bulk_operation_jobs%ROWTYPE;
  v_batch_nums INTEGER[];
BEGIN
  SELECT * INTO v_job
  FROM public.bulk_operation_jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BULK_JOB_NOT_FOUND: %', p_job_id;
  END IF;

  IF v_job.status = 'cancelled' THEN
    RAISE EXCEPTION 'BULK_JOB_CANCELLED: Job % sudah dibatalkan.', p_job_id;
  END IF;

  SELECT ARRAY_AGG(DISTINCT batch_number ORDER BY batch_number)
  INTO v_batch_nums
  FROM public.bulk_operation_items
  WHERE job_id = p_job_id
    AND status = 'failed';

  IF v_batch_nums IS NULL OR array_length(v_batch_nums, 1) IS NULL THEN
    RETURN jsonb_build_object('job', to_jsonb(v_job), 'retriedCount', 0);
  END IF;

  UPDATE public.bulk_operation_items
  SET
    status = 'pending',
    result_code = NULL,
    result_message = NULL,
    processed_at = NULL,
    updated_at = v_now
  WHERE job_id = p_job_id
    AND status = 'failed';

  UPDATE public.bulk_operation_batches
  SET
    status = 'pending',
    retry_count = retry_count + 1,
    locked_by = NULL,
    locked_at = NULL,
    lock_expires_at = NULL,
    error_code = NULL,
    error_message = NULL,
    completed_at = NULL,
    updated_at = v_now
  WHERE job_id = p_job_id
    AND batch_number = ANY(v_batch_nums);

  UPDATE public.bulk_operation_jobs
  SET
    status = 'processing',
    retry_count = retry_count + 1,
    completed_at = NULL,
    error_code = NULL,
    error_message = NULL,
    updated_at = v_now
  WHERE id = p_job_id
  RETURNING * INTO v_job;

  RETURN jsonb_build_object(
    'job', to_jsonb(v_job),
    'retriedCount', array_length(v_batch_nums, 1)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. Security Hardening: RLS + Service-Role-Only Privileges (Custom Auth safe)
-- ------------------------------------------------------------------------------
ALTER TABLE public.bulk_operation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulk_operation_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulk_operation_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bulk_operation_jobs_service_all ON public.bulk_operation_jobs;
CREATE POLICY bulk_operation_jobs_service_all ON public.bulk_operation_jobs
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS bulk_operation_batches_service_all ON public.bulk_operation_batches;
CREATE POLICY bulk_operation_batches_service_all ON public.bulk_operation_batches
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS bulk_operation_items_service_all ON public.bulk_operation_items;
CREATE POLICY bulk_operation_items_service_all ON public.bulk_operation_items
  FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE
  public.bulk_operation_jobs,
  public.bulk_operation_batches,
  public.bulk_operation_items
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.bulk_operation_jobs,
  public.bulk_operation_batches,
  public.bulk_operation_items
TO service_role;

REVOKE ALL ON FUNCTION public.morajaws_bulk_op_set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_claim_bulk_operation_batch(TEXT, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_commit_bulk_operation_batch(TEXT, INTEGER, TEXT, JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_retry_failed_bulk_operation_items(TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.morajaws_claim_bulk_operation_batch(TEXT, TEXT, INTEGER, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_commit_bulk_operation_batch(TEXT, INTEGER, TEXT, JSONB, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_retry_failed_bulk_operation_items(TEXT) TO service_role;

COMMIT;
