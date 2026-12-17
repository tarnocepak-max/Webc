-- ==============================================================================
-- Migration 028: Performance Scaling Indexes, Batched Checkpoint RPC &
-- Security Hardening (SECURITY INVOKER + Custom Auth Service-Role Enforcement)
--
-- Design & Safety Guarantees:
--   1. Strictly additive & non-destructive (CREATE INDEX IF NOT EXISTS,
--      CREATE OR REPLACE FUNCTION, ALTER FUNCTION). Zero DROP/TRUNCATE/DELETE.
--   2. Converts RPCs from Migration 020 & 027 from SECURITY DEFINER to
--      SECURITY INVOKER with pinned search_path = public, pg_temp and
--      strictly revokes PUBLIC/anon/authenticated privileges, keeping EXECUTE
--      granted solely to service_role (Express Backend Proxy using Custom Auth).
--   3. Evidence-backed indexes matching query predicates & ORDER BY clauses in
--      /api/sync/delta, /api/livechat/unread-summary, /api/tickets/search,
--      /api/work-orders/progress-history, /api/imports/*, and bulk jobs.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Evidence-Backed Query & Scaling Indexes
-- ------------------------------------------------------------------------------

-- Supports /api/sync/delta & /api/livechat/unread-summary (ticket_id IN + created_at >= since ORDER BY created_at DESC, id DESC)
CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket_created_id_desc
  ON public.ticket_messages (ticket_id, created_at DESC, id DESC);

-- Supports /api/sync/delta (getWorkOrdersUpdatedSinceFromSupabase: updated_at >= since ORDER BY updated_at DESC, id ASC)
CREATE INDEX IF NOT EXISTS idx_work_orders_active_updated_id
  ON public.work_orders (updated_at DESC, id ASC)
  WHERE COALESCE(is_deleted, false) = false;

-- Supports /api/work-orders/overdue, /api/dashboard/kpi-summary, /api/work-orders/kpi-drilldown
CREATE INDEX IF NOT EXISTS idx_work_orders_active_appt_agent_status
  ON public.work_orders (appointment_date, status_wo_agent)
  WHERE COALESCE(is_deleted, false) = false
    AND COALESCE(is_archived, false) = false;

-- Supports /api/tickets/search & case-insensitive WO lookups
CREATE INDEX IF NOT EXISTS idx_work_orders_wo_upper_active
  ON public.work_orders (UPPER(btrim(wo_number)))
  WHERE COALESCE(is_deleted, false) = false
    AND wo_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_work_orders_customer_active
  ON public.work_orders (id_customer, customer_id)
  WHERE COALESCE(is_deleted, false) = false;

-- Supports /api/work-orders/progress-history chronological cursor/limit queries
CREATE INDEX IF NOT EXISTS idx_wo_progress_history_created_id_desc
  ON public.wo_progress_report_history (created_at DESC, id DESC);

-- Supports O(failed) lookup & retry-failed on large 3,000+ item bulk_operation_jobs
CREATE INDEX IF NOT EXISTS idx_bulk_op_items_failed_only
  ON public.bulk_operation_items (job_id, item_index ASC)
  WHERE status = 'failed';

-- Supports /api/imports/jobs/:jobId batch staging loads & update-mode succeeded WO keyset lookups
CREATE INDEX IF NOT EXISTS idx_import_staging_job_batch_row
  ON public.import_staging_rows (job_id, batch_number, row_number ASC);

CREATE INDEX IF NOT EXISTS idx_import_staging_job_succeeded_row
  ON public.import_staging_rows (job_id, row_number ASC)
  WHERE processing_status = 'succeeded';

-- ------------------------------------------------------------------------------
-- 2. Single-Roundtrip Batched Item Checkpoint RPC (SECURITY INVOKER)
--    Replaces N/4 individual REST PATCH requests per chunk during step execution.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_checkpoint_bulk_operation_items(
  p_job_id TEXT,
  p_batch_number INTEGER,
  p_worker_id TEXT,
  p_item_results JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_batch_locked_by TEXT;
  v_batch_status TEXT;
  v_updated_count INTEGER := 0;
BEGIN
  SELECT locked_by, status
  INTO v_batch_locked_by, v_batch_status
  FROM public.bulk_operation_batches
  WHERE job_id = p_job_id
    AND batch_number = p_batch_number;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('checkpointed', 0, 'lockValid', FALSE);
  END IF;

  IF v_batch_status <> 'processing' OR v_batch_locked_by IS DISTINCT FROM p_worker_id THEN
    RETURN jsonb_build_object('checkpointed', 0, 'lockValid', FALSE);
  END IF;

  IF p_item_results IS NULL OR jsonb_typeof(p_item_results) <> 'array' OR jsonb_array_length(p_item_results) = 0 THEN
    RETURN jsonb_build_object('checkpointed', 0, 'lockValid', TRUE);
  END IF;

  WITH parsed AS (
    SELECT
      (elem->>'itemIndex')::INTEGER AS item_index,
      CASE
        WHEN COALESCE(NULLIF(btrim(elem->>'status'), ''), 'failed') IN (
          'pending', 'processing', 'succeeded', 'failed', 'skipped', 'ineligible', 'cancelled'
        ) THEN COALESCE(NULLIF(btrim(elem->>'status'), ''), 'failed')
        ELSE 'failed'
      END AS next_status,
      NULLIF(elem->>'code', '') AS next_code,
      NULLIF(elem->>'message', '') AS next_message,
      NULLIF(elem->>'woNumber', '') AS next_wo_number,
      elem->'resultPayload' AS next_result_payload
    FROM jsonb_array_elements(p_item_results) AS elem
    WHERE (elem->>'itemIndex') IS NOT NULL
  )
  UPDATE public.bulk_operation_items i
  SET
    status = p.next_status,
    result_code = COALESCE(p.next_code, i.result_code),
    result_message = COALESCE(p.next_message, i.result_message),
    wo_number = COALESCE(p.next_wo_number, i.wo_number),
    result_payload = COALESCE(p.next_result_payload, i.result_payload),
    processed_at = COALESCE(i.processed_at, v_now),
    updated_at = v_now
  FROM parsed p
  WHERE i.job_id = p_job_id
    AND i.batch_number = p_batch_number
    AND i.item_index = p.item_index
    AND i.status IN ('pending', 'processing', 'failed');

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  RETURN jsonb_build_object('checkpointed', v_updated_count, 'lockValid', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.morajaws_checkpoint_bulk_operation_items(TEXT, INTEGER, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.morajaws_checkpoint_bulk_operation_items(TEXT, INTEGER, TEXT, JSONB)
  TO service_role;

-- ------------------------------------------------------------------------------
-- 3. Security Hardening: Convert Migration 027 & 020 RPCs to SECURITY INVOKER
--    Custom Auth runs strictly via Express backend proxy using service_role;
--    no auth.uid() dependency and no SECURITY DEFINER privilege escalation.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_sig TEXT;
  v_sigs TEXT[] := ARRAY[
    'public.morajaws_claim_bulk_operation_batch(text, text, integer, boolean)',
    'public.morajaws_commit_bulk_operation_batch(text, integer, text, jsonb, integer)',
    'public.morajaws_retry_failed_bulk_operation_items(text)',
    'public.morajaws_find_existing_wo_numbers(text[])',
    'public.morajaws_sync_staged_count(text)',
    'public.morajaws_claim_import_batch(text, text, integer, boolean, integer)',
    'public.morajaws_commit_import_batch_atomic(text, integer, text, jsonb, text, integer, text, text)',
    'public.morajaws_fail_claimed_batch_atomic(text, integer, text, text, integer)',
    'public.morajaws_cancel_import_job_atomic(text, text, text)',
    'public.morajaws_retry_import_job_atomic(text)'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SECURITY INVOKER SET search_path = public, pg_temp', v_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_sig);
    END IF;
  END LOOP;
END $$;

COMMIT;
