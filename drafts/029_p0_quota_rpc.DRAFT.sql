-- =============================================================================
-- DRAFT, BELUM DISETUJUI, BERGANTUNG HASIL TASK 05
-- =============================================================================
-- File: drafts/029_p0_quota_rpc.DRAFT.sql
-- Status: DITAHAN (HELD) — JANGAN DIDAFTARKAN di server/migrationRunner.ts
--         dan JANGAN DIJALANKAN ke database production maupun staging sebelum:
--           1) Hasil verifikasi M1-M5 dan D1-D4 dari TASK 05 tersedia, AND
--           2) Keputusan pemilik A, B, dan C ditetapkan secara tertulis.
--
-- Catatan Desain:
--   - Konsisten dengan conventions migrations/028_performance_scaling_and_security_hardening.sql:
--       * CREATE OR REPLACE FUNCTION (tanpa DROP)
--       * SECURITY INVOKER
--       * SET search_path = public, pg_temp
--       * REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated
--       * GRANT EXECUTE ON FUNCTION ... TO service_role
--   - Advisory lock wajib 64-bit bigint (satu argumen):
--       pg_advisory_xact_lock(hashtextextended('staff_leave:' || <user_id>, 0))
--   - Urutan lock kanonis lintas RPC:
--       1. idempotency
--       2. users (ORDER BY id ASC FOR KEY SHARE)
--       3. requests (FOR UPDATE NOWAIT)
--       4. advisory scope (hashtextextended('staff_leave_scope:' || ..., 0))
--       5. advisory user  (hashtextextended('staff_leave:' || <user_id>, 0))
--       6. quotas (ORDER BY quota_year ASC FOR UPDATE)
--       7. schedules (staff_work_schedules)
--
-- Catatan Dependensi & Pemisahan Helper (TASK 06c):
--   - Normalisasi whitespace pada matcher SQL disamakan dengan JS
--     `String(v || '').trim().toLowerCase().replace(/\s+/g, ' ')`:
--       lower(COALESCE(x, ''))
--       -> regexp_replace(..., '^\s+|\s+$', '', 'g')
--       -> regexp_replace(..., '\s+', ' ', 'g')
--     (btrim() tidak dipakai karena btrim hanya menghapus spasi ASCII 0x20, bukan \t/\n/\r.)
--   - Helper kontraktor saja `public.morajaws_contractor_scope_matches` dipisahkan dari
--     matcher gabungan `public.morajaws_staff_scope_matches` (kontraktor + area).
--   - `public.morajaws_is_cuti_day_deductible` disertakan di draf ini (catatan: di
--     Migration 026 fungsi ini SECURITY DEFINER; di draf ini diselaraskan ke SECURITY INVOKER
--     sesuai konvensi Migration 028 — wajib ditinjau sebelum promosi dari DRAFT):
--       * rule scope_type = 'contractor'      -> morajaws_contractor_scope_matches(...)
--       * rule scope_type = 'contractor_area' -> morajaws_staff_scope_matches(...)
--   - Tidak mengubah migrations/026_* pada file draf ini.
--
-- Tabel Parity TS vs SQL (Scope Matcher):
-- +-----------------------------------+------------------------------------+--------------------------------------+-----------------------------------+-----------------------------------+
-- | Kasus Uji                         | TS Kontraktor-Saja                 | SQL Kontraktor-Saja                  | TS Gabungan (Kontraktor + Area)   | SQL Gabungan (Kontraktor + Area)  |
-- |                                   | doesContractorScopeMatchCanonical  | morajaws_contractor_scope_matches    | doesStaffScopeMatch               | morajaws_staff_scope_matches      |
-- +-----------------------------------+------------------------------------+--------------------------------------+-----------------------------------+-----------------------------------+
-- | Whitespace tab/newline:           | true (trim + collapse \s+ -> ' ')  | true (lower + trim \s+ + collapse)   | true (area & ctr dinormalisasi)   | true (area & ctr dinormalisasi)   |
-- | " \tPT\n  Alpha\r " vs "pt alpha" |                                    |                                      |                                   |                                   |
-- | Nama sama, ID berbeda:            | false (ID-first, no fallback nama) | false (ID-first, no fallback nama)   | false (gagal di tahap kontraktor) | false (gagal di tahap kontraktor) |
-- | (ctr-1, PT Alpha) vs (ctr-2, ...) |                                    |                                      |                                   |                                   |
-- | Area kosong / NULL / 'all'        | N/A (tidak memeriksa area)         | N/A (tidak memeriksa area)           | false (fail-closed area kosong)   | false (fail-closed area kosong)   |
-- | pada salah satu sisi              |                                    |                                      |                                   |                                   |
-- | Jakarta vs Jakarta Timur          | N/A (tidak memeriksa area)         | N/A (tidak memeriksa area)           | false (exact match, no substring) | false (exact match, no substring) |
-- +-----------------------------------+------------------------------------+--------------------------------------+-----------------------------------+-----------------------------------+
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1a. public.morajaws_contractor_scope_matches
--     Fail-closed canonical contractor-only scope matcher.
--     Parity with shared/woKpiEngine.ts doesContractorScopeMatchCanonical():
--       - Whitespace parity with JS trim().toLowerCase().replace(/\s+/g, ' ')
--       - AMBIGUOUS_SCOPE_TOKENS / INVALID_IDENTIFIER_TOKENS rejected
--       - Contractor ID-first: if both sides have contractor_id, mismatch = FALSE
--       - NO substring/position() matching ("PT Alpha" != "PT Alpha Fiber")
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_contractor_scope_matches(
  p_actor_contractor_id TEXT,
  p_actor_contractor TEXT,
  p_target_contractor_id TEXT,
  p_target_contractor TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ambiguous CONSTANT TEXT[] := ARRAY[
    'null', 'undefined', 'nan', '-', '—', '–', 'n/a', 'na', 'none', 'unknown',
    'all', '*', 'any', 'semua', 'semua area', 'semua vendor', 'semua contractor', 'semua kontraktor'
  ];
  v_a_cid TEXT := regexp_replace(regexp_replace(lower(COALESCE(p_actor_contractor_id, '')), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g');
  v_a_cname TEXT := regexp_replace(regexp_replace(lower(COALESCE(p_actor_contractor, '')), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g');
  v_t_cid TEXT := regexp_replace(regexp_replace(lower(COALESCE(p_target_contractor_id, '')), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g');
  v_t_cname TEXT := regexp_replace(regexp_replace(lower(COALESCE(p_target_contractor, '')), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g');
BEGIN
  IF v_a_cid = ANY(v_ambiguous) THEN v_a_cid := ''; END IF;
  IF v_a_cname = ANY(v_ambiguous) THEN v_a_cname := ''; END IF;
  IF v_t_cid = ANY(v_ambiguous) THEN v_t_cid := ''; END IF;
  IF v_t_cname = ANY(v_ambiguous) THEN v_t_cname := ''; END IF;

  IF (v_a_cid = '' AND v_a_cname = '') OR (v_t_cid = '' AND v_t_cname = '') THEN
    RETURN FALSE;
  END IF;

  -- Priority 1: Both IDs present -> strictly authoritative (no fallback to name)
  IF v_a_cid <> '' AND v_t_cid <> '' THEN
    RETURN (v_a_cid = v_t_cid);
  -- Priority 2: Exact normalized name fallback when at least one side lacks ID
  ELSIF v_a_cname <> '' AND v_t_cname <> '' THEN
    RETURN (v_a_cname = v_t_cname);
  -- Priority 3: Exact cross-field token match when one side only supplies raw ID in name slot
  ELSIF v_a_cid <> '' AND v_t_cid = '' AND v_t_cname <> '' THEN
    RETURN (v_a_cid = v_t_cname);
  ELSIF v_t_cid <> '' AND v_a_cid = '' AND v_a_cname <> '' THEN
    RETURN (v_a_cname = v_t_cid);
  END IF;

  RETURN FALSE;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1b. public.morajaws_staff_scope_matches
--     Fail-closed canonical contractor + area scope matcher.
--     Parity with server/staffLeaveService.ts doesStaffScopeMatch():
--       - Delegates contractor matching to morajaws_contractor_scope_matches()
--       - Whitespace parity with JS trim().toLowerCase().replace(/\s+/g, ' ')
--       - NO substring/position() matching ("Jakarta" != "Jakarta Timur")
--       - Empty or ambiguous area on EITHER side = FALSE (contractor_area strict)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_staff_scope_matches(
  p_actor_contractor_id TEXT,
  p_actor_contractor TEXT,
  p_actor_area TEXT,
  p_target_contractor_id TEXT,
  p_target_contractor TEXT,
  p_target_area TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ambiguous CONSTANT TEXT[] := ARRAY[
    'null', 'undefined', 'nan', '-', '—', '–', 'n/a', 'na', 'none', 'unknown',
    'all', '*', 'any', 'semua', 'semua area', 'semua vendor', 'semua contractor', 'semua kontraktor'
  ];
  v_a_area TEXT := regexp_replace(regexp_replace(lower(COALESCE(p_actor_area, '')), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g');
  v_t_area TEXT := regexp_replace(regexp_replace(lower(COALESCE(p_target_area, '')), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g');
BEGIN
  IF NOT public.morajaws_contractor_scope_matches(
    p_actor_contractor_id, p_actor_contractor,
    p_target_contractor_id, p_target_contractor
  ) THEN
    RETURN FALSE;
  END IF;

  IF v_a_area = ANY(v_ambiguous) THEN v_a_area := ''; END IF;
  IF v_t_area = ANY(v_ambiguous) THEN v_t_area := ''; END IF;

  -- Strict contractor_area requirement: empty or ambiguous area on either side = FALSE
  IF v_a_area = '' OR v_t_area = '' THEN
    RETURN FALSE;
  END IF;

  RETURN (v_a_area = v_t_area);
END;
$$;

-- -----------------------------------------------------------------------------
-- 1c. public.morajaws_is_cuti_day_deductible
--     Signature matches migrations/026_staff_leave_and_schedule_system.sql:770-778.
--     Uses morajaws_contractor_scope_matches for scope_type = 'contractor'
--     and morajaws_staff_scope_matches for scope_type = 'contractor_area'.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_is_cuti_day_deductible(
  p_user_id TEXT,
  p_user_role TEXT,
  p_contractor_id TEXT,
  p_contractor TEXT,
  p_area TEXT,
  p_date DATE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dow INTEGER := EXTRACT(DOW FROM p_date)::INTEGER; -- 0=Sun..6=Sat
  v_is_holiday BOOLEAN := FALSE;
  v_has_auto_off BOOLEAN := FALSE;
  v_rule public.staff_leave_schedule_rules%ROWTYPE;
  v_has_rule BOOLEAN := FALSE;
BEGIN
  IF p_date IS NULL THEN
    RETURN FALSE;
  END IF;

  -- 1. Exclude active national / joint / company holidays unless explicitly marked deduct_annual_quota = TRUE
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_national_holidays h
    WHERE h.is_active = TRUE
      AND h.holiday_date = p_date
      AND COALESCE(h.deduct_annual_quota, FALSE) = FALSE
      AND (
        jsonb_array_length(COALESCE(h.applicable_roles, '[]'::jsonb)) = 0
        OR h.applicable_roles ? COALESCE(p_user_role, '')
      )
  ) INTO v_is_holiday;

  IF v_is_holiday THEN
    RETURN FALSE;
  END IF;

  -- 2. Exclude dates with an existing APPROVED published 'auto' schedule row for the user
  IF NULLIF(btrim(COALESCE(p_user_id, '')), '') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.staff_work_schedules s
      WHERE s.user_id = p_user_id
        AND s.schedule_date = p_date
        AND s.status = 'APPROVED'
        AND s.source = 'auto'
    ) INTO v_has_auto_off;

    IF v_has_auto_off THEN
      RETURN FALSE;
    END IF;
  END IF;

  -- 3. Exclude user's fixed weekly off-day from the highest-specificity active rule
  SELECT * INTO v_rule
  FROM public.staff_leave_schedule_rules r
  WHERE r.is_active = TRUE
    AND (
      (r.scope_type = 'contractor_area'
        AND public.morajaws_staff_scope_matches(r.contractor_id, r.contractor_name, r.area, p_contractor_id, p_contractor, p_area))
      OR (r.scope_type = 'contractor'
        AND public.morajaws_contractor_scope_matches(r.contractor_id, r.contractor_name, p_contractor_id, p_contractor))
      OR (r.scope_type = 'role' AND r.role_code = p_user_role)
      OR (r.scope_type = 'global')
    )
  ORDER BY
    CASE r.scope_type
      WHEN 'contractor_area' THEN 1
      WHEN 'contractor' THEN 2
      WHEN 'role' THEN 3
      ELSE 4
    END ASC,
    r.priority ASC,
    r.created_at ASC
  LIMIT 1;

  v_has_rule := FOUND;
  IF v_has_rule AND COALESCE(v_rule.weekly_off_days, 0) > 0 THEN
    IF v_rule.rotation_mode = 'fixed' AND jsonb_array_length(COALESCE(v_rule.fixed_weekdays, '[]'::jsonb)) > 0 THEN
      IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(v_rule.fixed_weekdays) AS wd(val)
        WHERE wd.val ~ '^[0-6]$' AND wd.val::INTEGER = v_dow
      ) THEN
        RETURN FALSE;
      END IF;
    END IF;
  END IF;

  RETURN TRUE;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. public.morajaws_approve_staff_leave_tx
--    Fixes partial-deduction bug caused by PL/pgSQL RETURN jsonb_build_object
--    NOT rolling back prior UPDATEs.
--    Mandatory 3-step quota pattern:
--      (a) Lock ALL needed existing staff_leave_quotas rows (ORDER BY quota_year ASC FOR UPDATE)
--      (b) Validate sufficiency across ALL years -> RETURN error with ZERO DML if any fails
--      (c) Only after ALL years pass, INSERT missing rows & UPDATE used_days
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_approve_staff_leave_tx(
  p_request_id TEXT,
  p_actor_id TEXT,
  p_actor_name TEXT DEFAULT NULL,
  p_actor_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_clean_req_id TEXT := btrim(COALESCE(p_request_id, ''));
  v_clean_actor_id TEXT := btrim(COALESCE(p_actor_id, ''));
  v_clean_actor_role TEXT := NULLIF(btrim(COALESCE(p_actor_role, '')), '');
  v_peek_target_id TEXT;
  v_actor public.users%ROWTYPE;
  v_actor_found BOOLEAN := FALSE;
  v_target_user public.users%ROWTYPE;
  v_target_found BOOLEAN := FALSE;
  v_actor_name TEXT;
  v_actor_policy public.staff_leave_role_policies%ROWTYPE;
  v_req public.staff_leave_requests%ROWTYPE;
  v_target_role TEXT;
  v_target_contractor_id TEXT;
  v_target_contractor TEXT;
  v_target_area TEXT;
  v_scope_key TEXT;
  v_is_self_request BOOLEAN := FALSE;
  v_conflict RECORD;
  v_day DATE;
  v_sched_id TEXT;
  v_source TEXT;
  v_constraint TEXT;
  v_day_deducts BOOLEAN := FALSE;
  v_total_deducted INTEGER := 0;
  v_policy_default_quota INTEGER := 12;
  v_deductible_dates DATE[] := ARRAY[]::DATE[];
  v_needed_years INTEGER[] := ARRAY[]::INTEGER[];
  v_year_rec RECORD;
  v_quota_row public.staff_leave_quotas%ROWTYPE;
  v_available_days INTEGER := 0;
BEGIN
  IF v_clean_actor_id = '' THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'INVALID_ACTOR',
      'message', 'actor_id wajib diisi.'
    );
  END IF;

  -- [LOCK 1] idempotency: N/A (no idempotency key parameter in current signature)

  -- Unlocked peek of target user_id so [LOCK 2] users can be locked in deterministic id ASC order
  SELECT r.user_id
  INTO v_peek_target_id
  FROM public.staff_leave_requests r
  WHERE r.id = v_clean_req_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'NOT_FOUND',
      'message', 'Pengajuan libur/izin/cuti tidak ditemukan.'
    );
  END IF;

  -- [LOCK 2] users (deterministic id ASC order, FOR KEY SHARE)
  PERFORM 1
  FROM public.users u
  WHERE u.id IN (v_clean_actor_id, v_peek_target_id)
  ORDER BY u.id ASC
  FOR KEY SHARE;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_clean_actor_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(account_status, 'active') = 'active'
  LIMIT 1;
  v_actor_found := FOUND;

  IF NOT v_actor_found THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'ACTOR_NOT_FOUND_OR_INACTIVE',
      'message', 'Akun operator tidak ditemukan atau tidak aktif.'
    );
  END IF;

  IF v_clean_actor_role IS NOT NULL AND v_clean_actor_role <> v_actor.role THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'ACTOR_ROLE_MISMATCH',
      'message', 'Role operator tidak sesuai dengan data akun authoritative.'
    );
  END IF;

  v_actor_name := COALESCE(NULLIF(btrim(v_actor.name), ''), NULLIF(btrim(p_actor_name), ''), v_actor.username, v_actor.id);

  SELECT * INTO v_actor_policy
  FROM public.staff_leave_role_policies
  WHERE role_code = v_actor.role
    AND is_leave_enabled = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'ROLE_POLICY_DISABLED',
      'message', format('Kebijakan jadwal/cuti untuk role %s tidak aktif atau belum dikonfigurasi.', v_actor.role)
    );
  END IF;

  -- [LOCK 3] requests (FOR UPDATE NOWAIT)
  SELECT * INTO v_req
  FROM public.staff_leave_requests
  WHERE id = v_clean_req_id
  FOR UPDATE NOWAIT;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'NOT_FOUND',
      'message', 'Pengajuan libur/izin/cuti tidak ditemukan.'
    );
  END IF;

  IF v_req.user_id <> v_peek_target_id THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'CONCURRENT_LEAVE_LOCKED',
      'message', 'Data pemilik pengajuan berubah selama transaksi berlangsung.'
    );
  END IF;

  IF v_req.status <> 'PENDING' THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'INVALID_STATUS_TRANSITION',
      'message', format('Pengajuan sudah berstatus %s dan tidak dapat disetujui ulang.', v_req.status)
    );
  END IF;

  SELECT * INTO v_target_user
  FROM public.users
  WHERE id = v_req.user_id
  LIMIT 1;
  v_target_found := FOUND;

  IF v_target_found AND COALESCE(v_target_user.is_deleted, FALSE) = TRUE THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'TARGET_USER_DELETED',
      'message', 'Akun staff target sudah dihapus (soft-deleted).'
    );
  END IF;

  v_target_role := COALESCE(NULLIF(btrim(v_target_user.role), ''), v_req.user_role_snapshot);
  v_target_contractor_id := COALESCE(NULLIF(btrim(v_target_user.contractor_id), ''), v_req.contractor_id_snapshot);
  v_target_contractor := COALESCE(NULLIF(btrim(v_target_user.contractor), ''), v_req.contractor_snapshot);
  v_target_area := COALESCE(NULLIF(btrim(v_target_user.area), ''), v_req.area_snapshot);

  v_is_self_request := (v_req.user_id = v_actor.id);

  IF v_is_self_request THEN
    IF NOT COALESCE(v_actor_policy.auto_approve_own_request, FALSE) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'SELF_APPROVAL_FORBIDDEN',
        'message', 'Tidak diperbolehkan menyetujui pengajuan sendiri.'
      );
    END IF;
  ELSE
    IF NOT COALESCE(v_actor_policy.can_approve_subordinates, FALSE)
       OR v_actor_policy.approver_scope NOT IN ('contractor_area', 'global') THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'APPROVER_NOT_AUTHORIZED',
        'message', format('Role %s tidak memiliki kewenangan menyetujui pengajuan staff lain.', v_actor.role)
      );
    END IF;

    IF lower(btrim(COALESCE(v_actor.role, ''))) = 'leader'
       AND (
         (NULLIF(btrim(COALESCE(v_actor.contractor_id, '')), '') IS NULL
           AND NULLIF(btrim(COALESCE(v_actor.contractor, '')), '') IS NULL)
         OR NULLIF(btrim(COALESCE(v_actor.area, '')), '') IS NULL
       ) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'LEADER_SCOPE_INCOMPLETE',
        'message', 'Cakupan kontraktor atau area Leader belum lengkap.'
      );
    END IF;

    IF NOT (v_actor_policy.target_roles ? v_target_role) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'TARGET_ROLE_OUT_OF_POLICY',
        'message', format('Role %s tidak diizinkan menyetujui pengajuan role %s.', v_actor.role, v_target_role)
      );
    END IF;

    IF v_actor_policy.approver_scope = 'contractor_area' THEN
      IF NOT public.morajaws_staff_scope_matches(
        v_actor.contractor_id, v_actor.contractor, v_actor.area,
        v_target_contractor_id, v_target_contractor, v_target_area
      ) THEN
        RETURN jsonb_build_object(
          'success', FALSE,
          'code', 'OUT_OF_APPROVER_SCOPE',
          'message', 'Target staff berada di luar cakupan kontraktor/area approver.'
        );
      END IF;
    END IF;
  END IF;

  -- [LOCK 4] advisory scope lock (64-bit bigint via hashtextextended)
  IF v_actor_policy.approver_scope = 'contractor_area' THEN
    v_scope_key := format(
      'staff_leave_scope:%s:%s',
      lower(btrim(COALESCE(v_target_contractor_id, v_target_contractor, ''))),
      lower(btrim(COALESCE(v_target_area, '')))
    );
    PERFORM pg_advisory_xact_lock(hashtextextended(v_scope_key, 0));
  END IF;

  -- [LOCK 5] advisory user lock (64-bit bigint via hashtextextended)
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_leave:' || v_req.user_id, 0));

  -- Evaluate CUTI deductibility BEFORE locking quotas / superseding any 'auto' rows
  IF v_req.leave_type = 'CUTI' THEN
    SELECT COALESCE(ARRAY_AGG(d::date ORDER BY d::date), ARRAY[]::DATE[])
    INTO v_deductible_dates
    FROM generate_series(v_req.start_date, v_req.end_date, interval '1 day') AS d
    WHERE public.morajaws_is_cuti_day_deductible(
      v_req.user_id, v_target_role, v_target_contractor_id, v_target_contractor, v_target_area, d::date
    );

    SELECT COALESCE(ARRAY_AGG(DISTINCT EXTRACT(YEAR FROM d_val)::INTEGER ORDER BY 1), ARRAY[]::INTEGER[])
    INTO v_needed_years
    FROM unnest(v_deductible_dates) AS d_val;

    SELECT COALESCE(annual_leave_quota_days, 12) INTO v_policy_default_quota
    FROM public.staff_leave_role_policies
    WHERE role_code = v_target_role
    LIMIT 1;
    v_policy_default_quota := COALESCE(v_policy_default_quota, 12);

    -- [LOCK 6a] Lock ALL needed existing staff_leave_quotas rows (ORDER BY quota_year ASC).
    -- ZERO DML before step 6b validates ALL years.
    IF array_length(v_needed_years, 1) > 0 THEN
      PERFORM 1
      FROM public.staff_leave_quotas q
      WHERE q.user_id = v_req.user_id
        AND q.quota_year = ANY(v_needed_years)
      ORDER BY q.quota_year ASC
      FOR UPDATE;

      -- [STEP 6b] Validate sufficiency across ALL years before ANY DML occurs.
      FOR v_year_rec IN
        SELECT
          EXTRACT(YEAR FROM d_val)::INTEGER AS q_year,
          COUNT(*)::INTEGER AS deduct_cnt
        FROM unnest(v_deductible_dates) AS d_val
        GROUP BY 1
        ORDER BY 1 ASC
      LOOP
        IF COALESCE(v_year_rec.deduct_cnt, 0) > 0 THEN
          SELECT * INTO v_quota_row
          FROM public.staff_leave_quotas
          WHERE user_id = v_req.user_id
            AND quota_year = v_year_rec.q_year;

          IF FOUND THEN
            v_available_days := (v_quota_row.annual_quota_days + v_quota_row.carry_over_days + v_quota_row.adjustment_days) - v_quota_row.used_days;
          ELSE
            v_available_days := v_policy_default_quota;
          END IF;

          IF v_available_days < v_year_rec.deduct_cnt THEN
            -- ZERO DML has been executed at this point -> safe to RETURN error JSON.
            RETURN jsonb_build_object(
              'success', FALSE,
              'code', 'INSUFFICIENT_LEAVE_QUOTA',
              'quotaYear', v_year_rec.q_year,
              'requiredDays', v_year_rec.deduct_cnt,
              'remainingDays', GREATEST(0, v_available_days),
              'message', format(
                'Sisa kuota CUTI tahun %s tidak mencukupi (tersisa %s hari, dibutuhkan %s hari kerja).',
                v_year_rec.q_year, GREATEST(0, v_available_days), v_year_rec.deduct_cnt
              )
            );
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- [LOCK 7] Check schedule conflicts on staff_work_schedules (read under advisory user lock)
  SELECT schedule_date, leave_type, request_id
  INTO v_conflict
  FROM public.staff_work_schedules
  WHERE user_id = v_req.user_id
    AND status = 'APPROVED'
    AND source <> 'auto'
    AND schedule_date BETWEEN v_req.start_date AND v_req.end_date
  ORDER BY schedule_date ASC
  LIMIT 1;

  IF FOUND THEN
    -- Still ZERO DML executed -> safe to RETURN error JSON.
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'SCHEDULE_DATE_CONFLICT',
      'conflictDate', v_conflict.schedule_date,
      'conflictLeaveType', v_conflict.leave_type,
      'conflictRequestId', v_conflict.request_id,
      'message', format(
        'Staff sudah memiliki jadwal %s yang disetujui pada tanggal %s.',
        v_conflict.leave_type,
        to_char(v_conflict.schedule_date, 'YYYY-MM-DD')
      )
    );
  END IF;

  -- [STEP 6c] All validations passed -> perform quota INSERT/UPDATE DML
  IF v_req.leave_type = 'CUTI' AND array_length(v_needed_years, 1) > 0 THEN
    FOR v_year_rec IN
      SELECT
        EXTRACT(YEAR FROM d_val)::INTEGER AS q_year,
        COUNT(*)::INTEGER AS deduct_cnt
      FROM unnest(v_deductible_dates) AS d_val
      GROUP BY 1
      ORDER BY 1 ASC
    LOOP
      IF COALESCE(v_year_rec.deduct_cnt, 0) > 0 THEN
        INSERT INTO public.staff_leave_quotas (
          id, user_id, quota_year, annual_quota_days, carry_over_days, adjustment_days, used_days, created_at, updated_at
        )
        VALUES (
          'slq_' || substr(md5(v_req.user_id || ':' || v_year_rec.q_year::text), 1, 18),
          v_req.user_id, v_year_rec.q_year, v_policy_default_quota, 0, 0, 0, v_now, v_now
        )
        ON CONFLICT (user_id, quota_year) DO NOTHING;

        UPDATE public.staff_leave_quotas
        SET used_days = used_days + v_year_rec.deduct_cnt,
            updated_at = v_now
        WHERE user_id = v_req.user_id
          AND quota_year = v_year_rec.q_year;

        v_total_deducted := v_total_deducted + v_year_rec.deduct_cnt;
      END IF;
    END LOOP;
  END IF;

  -- Update request status
  UPDATE public.staff_leave_requests
  SET
    status = 'APPROVED',
    quota_deducted_days = v_total_deducted,
    approver_id = v_actor.id,
    approver_name = v_actor_name,
    approver_role = v_actor.role,
    approved_at = v_now,
    auto_approved = (v_is_self_request AND COALESCE(v_actor_policy.auto_approve_own_request, FALSE)),
    updated_at = v_now
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  -- [DML 7] Supersede overlapping APPROVED 'auto' schedules & upsert approved schedules
  UPDATE public.staff_work_schedules
  SET
    status = 'SUPERSEDED',
    superseded_by_request_id = v_req.id,
    deducts_quota = FALSE,
    updated_at = v_now
  WHERE user_id = v_req.user_id
    AND status = 'APPROVED'
    AND source = 'auto'
    AND schedule_date BETWEEN v_req.start_date AND v_req.end_date;

  v_source := CASE
    WHEN v_req.entry_source IN ('leader_schedule', 'admin_schedule') THEN v_req.entry_source
    ELSE 'leave_request'
  END;

  FOR v_day IN
    SELECT d::date
    FROM generate_series(v_req.start_date, v_req.end_date, interval '1 day') AS d
  LOOP
    v_day_deducts := (v_req.leave_type = 'CUTI') AND (v_day = ANY(v_deductible_dates));
    v_sched_id := 'sws_' || substr(md5(v_req.id || ':' || to_char(v_day, 'YYYY-MM-DD')), 1, 20);
    INSERT INTO public.staff_work_schedules (
      id, request_id, user_id, schedule_date, leave_type, deducts_quota, status, source,
      contractor_id_snapshot, contractor_snapshot, area_snapshot, notes,
      approved_by_id, approved_by_name, approved_at, created_at, updated_at
    )
    VALUES (
      v_sched_id, v_req.id, v_req.user_id, v_day, v_req.leave_type, v_day_deducts, 'APPROVED', v_source,
      v_req.contractor_id_snapshot, v_req.contractor_snapshot, v_req.area_snapshot, v_req.reason,
      v_actor.id, v_actor_name, v_now, v_now, v_now
    )
    ON CONFLICT (request_id, schedule_date) DO UPDATE
    SET
      leave_type = EXCLUDED.leave_type,
      deducts_quota = EXCLUDED.deducts_quota,
      status = 'APPROVED',
      approved_by_id = EXCLUDED.approved_by_id,
      approved_by_name = EXCLUDED.approved_by_name,
      approved_at = EXCLUDED.approved_at,
      updated_at = v_now;
  END LOOP;

  RETURN jsonb_build_object(
    'success', TRUE,
    'request', to_jsonb(v_req),
    'quotaDeductedDays', v_total_deducted
  );
EXCEPTION
  WHEN lock_not_available THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'CONCURRENT_LEAVE_LOCKED',
      'message', 'Pengajuan sedang diproses oleh transaksi lain.'
    );
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'uq_staff_work_schedules_active_user_date' THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'SCHEDULE_DATE_CONFLICT',
        'message', 'Terdeteksi bentrok jadwal pada salah satu tanggal dalam rentang pengajuan.'
      );
    END IF;
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'DUPLICATE_RECORD',
      'message', format('Terjadi duplikasi data (%s).', COALESCE(v_constraint, 'unique_violation'))
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. public.morajaws_create_direct_staff_schedule_tx
--    Same mandatory 3-step zero-DML quota validation & canonical lock order.
--    Signature matches migrations/026_staff_leave_and_schedule_system.sql:1221-1238.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_create_direct_staff_schedule_tx(
  p_request_id TEXT,
  p_target_user_id TEXT,
  p_target_user_name TEXT,
  p_target_user_role TEXT,
  p_contractor_id TEXT,
  p_contractor TEXT,
  p_area TEXT,
  p_entry_source TEXT,
  p_leave_type TEXT,
  p_start_date DATE,
  p_end_date DATE,
  p_reason TEXT,
  p_actor_id TEXT,
  p_actor_name TEXT DEFAULT NULL,
  p_actor_role TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_clean_actor_id TEXT := btrim(COALESCE(p_actor_id, ''));
  v_clean_actor_role TEXT := NULLIF(btrim(COALESCE(p_actor_role, '')), '');
  v_clean_target_id TEXT := btrim(COALESCE(p_target_user_id, ''));
  v_actor public.users%ROWTYPE;
  v_target public.users%ROWTYPE;
  v_actor_name TEXT;
  v_target_name TEXT;
  v_actor_policy public.staff_leave_role_policies%ROWTYPE;
  v_target_policy public.staff_leave_role_policies%ROWTYPE;
  v_req public.staff_leave_requests%ROWTYPE;
  v_conflict RECORD;
  v_day DATE;
  v_sched_id TEXT;
  v_clean_reason TEXT := btrim(COALESCE(p_reason, ''));
  v_clean_req_id TEXT := COALESCE(
    NULLIF(btrim(p_request_id), ''),
    'slr_' || substr(md5(random()::text || clock_timestamp()::text), 1, 18)
  );
  v_scope_key TEXT;
  v_constraint TEXT;
  v_sched_source TEXT;
  v_day_deducts BOOLEAN := FALSE;
  v_total_deducted INTEGER := 0;
  v_deductible_dates DATE[] := ARRAY[]::DATE[];
  v_needed_years INTEGER[] := ARRAY[]::INTEGER[];
  v_year_rec RECORD;
  v_policy_default_quota INTEGER := 12;
  v_quota_row public.staff_leave_quotas%ROWTYPE;
  v_available_days INTEGER := 0;
  v_eff_cid TEXT;
  v_eff_cname TEXT;
  v_eff_area TEXT;
BEGIN
  IF v_clean_target_id = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_TARGET_USER', 'message', 'Target staff wajib diisi.');
  END IF;
  IF v_clean_actor_id = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ACTOR', 'message', 'actor_id wajib diisi.');
  END IF;
  IF p_entry_source NOT IN ('leader_schedule', 'admin_schedule') THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ENTRY_SOURCE', 'message', 'Sumber jadwal langsung tidak valid.');
  END IF;
  IF p_leave_type NOT IN ('LIBUR', 'IZIN', 'CUTI', 'SAKIT') THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_LEAVE_TYPE', 'message', 'Tipe jadwal/izin tidak valid.');
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_DATE_RANGE', 'message', 'Rentang tanggal tidak valid.');
  END IF;
  IF (p_end_date - p_start_date) > 90 THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'DATE_RANGE_TOO_LONG', 'message', 'Rentang jadwal maksimal 90 hari.');
  END IF;
  IF v_clean_reason = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_REASON', 'message', 'Alasan / keterangan jadwal wajib diisi.');
  END IF;

  -- [LOCK 1] idempotency: N/A

  -- [LOCK 2] users (deterministic id ASC order, FOR KEY SHARE)
  PERFORM 1
  FROM public.users u
  WHERE u.id IN (v_clean_actor_id, v_clean_target_id)
  ORDER BY u.id ASC
  FOR KEY SHARE;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_clean_actor_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(account_status, 'active') = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'ACTOR_NOT_FOUND_OR_INACTIVE', 'message', 'Akun operator tidak ditemukan atau tidak aktif.');
  END IF;

  IF v_clean_actor_role IS NOT NULL AND v_clean_actor_role <> v_actor.role THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'ACTOR_ROLE_MISMATCH', 'message', 'Role operator tidak sesuai dengan data akun authoritative.');
  END IF;

  v_actor_name := COALESCE(NULLIF(btrim(v_actor.name), ''), NULLIF(btrim(p_actor_name), ''), v_actor.username, v_actor.id);

  SELECT * INTO v_target
  FROM public.users
  WHERE id = v_clean_target_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(account_status, 'active') = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'TARGET_USER_NOT_FOUND_OR_INACTIVE', 'message', 'Target staff tidak ditemukan atau tidak aktif.');
  END IF;

  v_target_name := COALESCE(NULLIF(btrim(v_target.name), ''), NULLIF(btrim(p_target_user_name), ''), v_target.username, v_target.id);

  -- [LOCK 3] requests: N/A (new request row inserted only after all checks pass)

  SELECT * INTO v_actor_policy
  FROM public.staff_leave_role_policies
  WHERE role_code = v_actor.role
    AND is_leave_enabled = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'ROLE_POLICY_DISABLED', 'message', format('Kebijakan jadwal untuk role %s tidak aktif.', v_actor.role));
  END IF;

  SELECT * INTO v_target_policy
  FROM public.staff_leave_role_policies
  WHERE role_code = v_target.role
    AND is_leave_enabled = TRUE
    AND can_be_scheduled = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'TARGET_ROLE_NOT_SCHEDULABLE', 'message', format('Role target %s tidak diaktifkan untuk penjadwalan.', v_target.role));
  END IF;

  IF p_entry_source = 'admin_schedule' AND v_actor_policy.approver_scope <> 'global' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'FORBIDDEN_ENTRY_SOURCE', 'message', 'Sumber admin_schedule hanya diperbolehkan untuk role dengan scope global.');
  END IF;

  IF v_target.id = v_actor.id THEN
    IF NOT COALESCE(v_actor_policy.auto_approve_own_request, FALSE) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'SELF_APPROVAL_FORBIDDEN',
        'message', 'Tidak diperbolehkan menyetujui/menjadwalkan pengajuan diri sendiri secara langsung.'
      );
    END IF;
  ELSE
    IF NOT COALESCE(v_actor_policy.can_approve_subordinates, FALSE)
       OR NOT COALESCE(v_actor_policy.auto_approve_direct_schedule, FALSE)
       OR v_actor_policy.approver_scope NOT IN ('contractor_area', 'global') THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'APPROVER_NOT_AUTHORIZED',
        'message', format('Role %s tidak berwenang membuat jadwal langsung untuk staff lain.', v_actor.role)
      );
    END IF;

    IF lower(btrim(COALESCE(v_actor.role, ''))) = 'leader'
       AND (
         (NULLIF(btrim(COALESCE(v_actor.contractor_id, '')), '') IS NULL
           AND NULLIF(btrim(COALESCE(v_actor.contractor, '')), '') IS NULL)
         OR NULLIF(btrim(COALESCE(v_actor.area, '')), '') IS NULL
       ) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'LEADER_SCOPE_INCOMPLETE',
        'message', 'Cakupan kontraktor atau area Leader belum lengkap.'
      );
    END IF;

    IF NOT (v_actor_policy.target_roles ? v_target.role) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'TARGET_ROLE_OUT_OF_POLICY',
        'message', format('Role %s tidak diizinkan menjadwalkan role %s.', v_actor.role, v_target.role)
      );
    END IF;

    IF v_actor_policy.approver_scope = 'contractor_area' THEN
      IF NOT public.morajaws_staff_scope_matches(
        v_actor.contractor_id, v_actor.contractor, v_actor.area,
        v_target.contractor_id, v_target.contractor, v_target.area
      ) THEN
        RETURN jsonb_build_object(
          'success', FALSE,
          'code', 'OUT_OF_APPROVER_SCOPE',
          'message', 'Target staff berada di luar cakupan kontraktor/area approver.'
        );
      END IF;
    END IF;
  END IF;

  v_eff_cid := COALESCE(NULLIF(btrim(v_target.contractor_id), ''), NULLIF(btrim(COALESCE(p_contractor_id, '')), ''));
  v_eff_cname := COALESCE(NULLIF(btrim(v_target.contractor), ''), NULLIF(btrim(COALESCE(p_contractor, '')), ''));
  v_eff_area := COALESCE(NULLIF(btrim(v_target.area), ''), NULLIF(btrim(COALESCE(p_area, '')), ''));

  -- [LOCK 4] advisory scope lock (64-bit bigint via hashtextextended)
  IF v_actor_policy.approver_scope = 'contractor_area' THEN
    v_scope_key := format(
      'staff_leave_scope:%s:%s',
      lower(btrim(COALESCE(v_eff_cid, v_eff_cname, ''))),
      lower(btrim(COALESCE(v_eff_area, '')))
    );
    PERFORM pg_advisory_xact_lock(hashtextextended(v_scope_key, 0));
  END IF;

  -- [LOCK 5] advisory user lock (64-bit bigint via hashtextextended)
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_leave:' || v_target.id, 0));

  v_sched_source := CASE
    WHEN lower(COALESCE(p_metadata->>'autoGenerated', 'false')) = 'true'
      OR lower(COALESCE(p_metadata->>'scheduleSource', '')) = 'auto'
    THEN 'auto'
    ELSE p_entry_source
  END;

  -- Evaluate CUTI deductibility BEFORE locking quotas / superseding any 'auto' rows
  IF p_leave_type = 'CUTI' THEN
    SELECT COALESCE(ARRAY_AGG(d::date ORDER BY d::date), ARRAY[]::DATE[])
    INTO v_deductible_dates
    FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
    WHERE public.morajaws_is_cuti_day_deductible(
      v_target.id, v_target.role, v_eff_cid, v_eff_cname, v_eff_area, d::date
    );

    SELECT COALESCE(ARRAY_AGG(DISTINCT EXTRACT(YEAR FROM d_val)::INTEGER ORDER BY 1), ARRAY[]::INTEGER[])
    INTO v_needed_years
    FROM unnest(v_deductible_dates) AS d_val;

    v_policy_default_quota := COALESCE(v_target_policy.annual_leave_quota_days, 12);

    -- [LOCK 6a] Lock ALL needed existing staff_leave_quotas rows (ORDER BY quota_year ASC).
    -- ZERO DML before step 6b validates ALL years.
    IF array_length(v_needed_years, 1) > 0 THEN
      PERFORM 1
      FROM public.staff_leave_quotas q
      WHERE q.user_id = v_target.id
        AND q.quota_year = ANY(v_needed_years)
      ORDER BY q.quota_year ASC
      FOR UPDATE;

      -- [STEP 6b] Validate sufficiency across ALL years before ANY DML occurs.
      FOR v_year_rec IN
        SELECT
          EXTRACT(YEAR FROM d_val)::INTEGER AS q_year,
          COUNT(*)::INTEGER AS deduct_cnt
        FROM unnest(v_deductible_dates) AS d_val
        GROUP BY 1
        ORDER BY 1 ASC
      LOOP
        IF COALESCE(v_year_rec.deduct_cnt, 0) > 0 THEN
          SELECT * INTO v_quota_row
          FROM public.staff_leave_quotas
          WHERE user_id = v_target.id
            AND quota_year = v_year_rec.q_year;

          IF FOUND THEN
            v_available_days := (v_quota_row.annual_quota_days + v_quota_row.carry_over_days + v_quota_row.adjustment_days) - v_quota_row.used_days;
          ELSE
            v_available_days := v_policy_default_quota;
          END IF;

          IF v_available_days < v_year_rec.deduct_cnt THEN
            -- ZERO DML has been executed at this point -> safe to RETURN error JSON.
            RETURN jsonb_build_object(
              'success', FALSE,
              'code', 'INSUFFICIENT_LEAVE_QUOTA',
              'quotaYear', v_year_rec.q_year,
              'requiredDays', v_year_rec.deduct_cnt,
              'remainingDays', GREATEST(0, v_available_days),
              'message', format(
                'Sisa kuota CUTI tahun %s tidak mencukupi (tersisa %s hari, dibutuhkan %s hari kerja).',
                v_year_rec.q_year, GREATEST(0, v_available_days), v_year_rec.deduct_cnt
              )
            );
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- [LOCK 7] Check schedule conflicts on staff_work_schedules (read under advisory user lock)
  IF v_sched_source = 'auto' THEN
    SELECT schedule_date, leave_type, request_id
    INTO v_conflict
    FROM public.staff_work_schedules
    WHERE user_id = v_target.id
      AND status = 'APPROVED'
      AND schedule_date BETWEEN p_start_date AND p_end_date
    ORDER BY schedule_date ASC
    LIMIT 1;
  ELSE
    SELECT schedule_date, leave_type, request_id
    INTO v_conflict
    FROM public.staff_work_schedules
    WHERE user_id = v_target.id
      AND status = 'APPROVED'
      AND source <> 'auto'
      AND schedule_date BETWEEN p_start_date AND p_end_date
    ORDER BY schedule_date ASC
    LIMIT 1;
  END IF;

  IF FOUND THEN
    -- Still ZERO DML executed -> safe to RETURN error JSON.
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'SCHEDULE_DATE_CONFLICT',
      'conflictDate', v_conflict.schedule_date,
      'conflictLeaveType', v_conflict.leave_type,
      'conflictRequestId', v_conflict.request_id,
      'message', format(
        'Staff sudah memiliki jadwal %s yang disetujui pada tanggal %s.',
        v_conflict.leave_type,
        to_char(v_conflict.schedule_date, 'YYYY-MM-DD')
      )
    );
  END IF;

  -- [STEP 6c] All validations passed -> perform quota INSERT/UPDATE DML
  IF p_leave_type = 'CUTI' AND array_length(v_needed_years, 1) > 0 THEN
    FOR v_year_rec IN
      SELECT
        EXTRACT(YEAR FROM d_val)::INTEGER AS q_year,
        COUNT(*)::INTEGER AS deduct_cnt
      FROM unnest(v_deductible_dates) AS d_val
      GROUP BY 1
      ORDER BY 1 ASC
    LOOP
      IF COALESCE(v_year_rec.deduct_cnt, 0) > 0 THEN
        INSERT INTO public.staff_leave_quotas (
          id, user_id, quota_year, annual_quota_days, carry_over_days, adjustment_days, used_days, created_at, updated_at
        )
        VALUES (
          'slq_' || substr(md5(v_target.id || ':' || v_year_rec.q_year::text), 1, 18),
          v_target.id, v_year_rec.q_year, v_policy_default_quota, 0, 0, 0, v_now, v_now
        )
        ON CONFLICT (user_id, quota_year) DO NOTHING;

        UPDATE public.staff_leave_quotas
        SET used_days = used_days + v_year_rec.deduct_cnt,
            updated_at = v_now
        WHERE user_id = v_target.id
          AND quota_year = v_year_rec.q_year;

        v_total_deducted := v_total_deducted + v_year_rec.deduct_cnt;
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.staff_leave_requests (
    id, user_id, user_name_snapshot, user_role_snapshot,
    contractor_id_snapshot, contractor_snapshot, area_snapshot,
    entry_source, leave_type, start_date, end_date, quota_deducted_days, reason, status,
    submitted_by_id, submitted_by_name, submitted_by_role,
    approver_id, approver_name, approver_role, approved_at,
    auto_approved, metadata, created_at, updated_at
  )
  VALUES (
    v_clean_req_id,
    v_target.id,
    v_target_name,
    v_target.role,
    v_eff_cid,
    v_eff_cname,
    v_eff_area,
    p_entry_source, p_leave_type, p_start_date, p_end_date, v_total_deducted, v_clean_reason, 'APPROVED',
    v_actor.id, v_actor_name, v_actor.role,
    v_actor.id, v_actor_name, v_actor.role, v_now,
    TRUE, COALESCE(p_metadata, '{}'::jsonb), v_now, v_now
  )
  RETURNING * INTO v_req;

  -- [DML 7] Supersede overlapping APPROVED 'auto' schedules (when manual) & insert rows
  IF v_sched_source <> 'auto' THEN
    UPDATE public.staff_work_schedules
    SET
      status = 'SUPERSEDED',
      superseded_by_request_id = v_req.id,
      deducts_quota = FALSE,
      updated_at = v_now
    WHERE user_id = v_target.id
      AND status = 'APPROVED'
      AND source = 'auto'
      AND schedule_date BETWEEN p_start_date AND p_end_date;
  END IF;

  FOR v_day IN
    SELECT d::date
    FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
  LOOP
    v_day_deducts := (p_leave_type = 'CUTI') AND (v_day = ANY(v_deductible_dates));
    v_sched_id := 'sws_' || substr(md5(v_req.id || ':' || to_char(v_day, 'YYYY-MM-DD')), 1, 20);
    INSERT INTO public.staff_work_schedules (
      id, request_id, user_id, schedule_date, leave_type, deducts_quota, status, source,
      contractor_id_snapshot, contractor_snapshot, area_snapshot, notes,
      approved_by_id, approved_by_name, approved_at, created_at, updated_at
    )
    VALUES (
      v_sched_id, v_req.id, v_target.id, v_day, p_leave_type, v_day_deducts, 'APPROVED', v_sched_source,
      v_req.contractor_id_snapshot, v_req.contractor_snapshot, v_req.area_snapshot, v_clean_reason,
      v_actor.id, v_actor_name, v_now, v_now, v_now
    );
  END LOOP;

  RETURN jsonb_build_object(
    'success', TRUE,
    'request', to_jsonb(v_req),
    'quotaDeductedDays', v_total_deducted
  );
EXCEPTION
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'uq_staff_work_schedules_active_user_date' THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'SCHEDULE_DATE_CONFLICT',
        'message', 'Terdeteksi bentrok jadwal pada salah satu tanggal dalam rentang yang dipilih.'
      );
    END IF;
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'DUPLICATE_RECORD',
      'message', format('Terjadi duplikasi data (%s).', COALESCE(v_constraint, 'unique_violation'))
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. public.morajaws_upsert_staff_leave_quota_tx
--    Atomic quota upsert eliminating the read-then-write TOCTOU window in
--    server/staffLeaveService.ts upsertStaffQuota().
--    - Advisory lock per user (hashtextextended('staff_leave:' || user_id, 0))
--    - SELECT ... FOR UPDATE on target (user_id, quota_year)
--    - Rejects QUOTA_BELOW_USED_DAYS with ZERO DML
--    - NEVER touches used_days (uses column DEFAULT 0 on INSERT; omitted on UPDATE)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_upsert_staff_leave_quota_tx(
  p_user_id TEXT,
  p_quota_year INTEGER,
  p_annual_quota_days INTEGER,
  p_carry_over_days INTEGER,
  p_adjustment_days INTEGER,
  p_notes TEXT,
  p_actor_id TEXT,
  p_actor_name TEXT DEFAULT NULL,
  p_actor_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_clean_user_id TEXT := btrim(COALESCE(p_user_id, ''));
  v_clean_actor_id TEXT := btrim(COALESCE(p_actor_id, ''));
  v_clean_actor_role TEXT := NULLIF(btrim(COALESCE(p_actor_role, '')), '');
  v_actor public.users%ROWTYPE;
  v_target public.users%ROWTYPE;
  v_actor_name TEXT;
  v_quota_row public.staff_leave_quotas%ROWTYPE;
  v_current_used INTEGER := 0;
  v_new_total INTEGER := 0;
  v_saved public.staff_leave_quotas%ROWTYPE;
  v_clean_notes TEXT := NULLIF(btrim(COALESCE(p_notes, '')), '');
BEGIN
  IF v_clean_user_id = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_USER_ID', 'message', 'User ID staff wajib diisi.');
  END IF;
  IF v_clean_actor_id = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ACTOR', 'message', 'actor_id wajib diisi.');
  END IF;
  IF p_quota_year IS NULL OR p_quota_year < 2020 OR p_quota_year > 2100 THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_QUOTA_YEAR', 'message', 'Tahun kuota tidak valid.');
  END IF;
  IF p_annual_quota_days IS NULL OR p_annual_quota_days < 0 OR p_annual_quota_days > 365 THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ANNUAL_QUOTA', 'message', 'annual_quota_days harus 0-365.');
  END IF;
  IF p_carry_over_days IS NULL OR p_carry_over_days < 0 OR p_carry_over_days > 365 THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_CARRY_OVER', 'message', 'carry_over_days harus 0-365.');
  END IF;
  IF p_adjustment_days IS NULL OR p_adjustment_days < -365 OR p_adjustment_days > 365 THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ADJUSTMENT', 'message', 'adjustment_days harus -365 sampai 365.');
  END IF;

  -- [LOCK 1] idempotency: N/A

  -- [LOCK 2] users (deterministic id ASC order, FOR KEY SHARE)
  PERFORM 1
  FROM public.users u
  WHERE u.id IN (v_clean_actor_id, v_clean_user_id)
  ORDER BY u.id ASC
  FOR KEY SHARE;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_clean_actor_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(account_status, 'active') = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'ACTOR_NOT_FOUND_OR_INACTIVE', 'message', 'Akun operator tidak ditemukan atau tidak aktif.');
  END IF;

  IF v_clean_actor_role IS NOT NULL AND v_clean_actor_role <> v_actor.role THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'ACTOR_ROLE_MISMATCH', 'message', 'Role operator tidak sesuai dengan data akun authoritative.');
  END IF;

  IF lower(btrim(COALESCE(v_actor.role, ''))) <> 'super_admin' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'FORBIDDEN_ROLE', 'message', 'Hanya Superadmin yang dapat mengatur kuota cuti tahunan staff.');
  END IF;

  v_actor_name := COALESCE(NULLIF(btrim(v_actor.name), ''), NULLIF(btrim(p_actor_name), ''), v_actor.username, v_actor.id);

  SELECT * INTO v_target
  FROM public.users
  WHERE id = v_clean_user_id
    AND COALESCE(is_deleted, FALSE) = FALSE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'TARGET_USER_NOT_FOUND_OR_INACTIVE', 'message', 'Staff tidak ditemukan atau sudah dihapus.');
  END IF;

  -- [LOCK 3] requests: N/A
  -- [LOCK 4] advisory scope: N/A (super_admin global quota update)

  -- [LOCK 5] advisory user lock (64-bit bigint via hashtextextended)
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_leave:' || v_clean_user_id, 0));

  -- [LOCK 6] quotas (SELECT ... FOR UPDATE)
  SELECT * INTO v_quota_row
  FROM public.staff_leave_quotas
  WHERE user_id = v_clean_user_id
    AND quota_year = p_quota_year
  FOR UPDATE;

  IF FOUND THEN
    v_current_used := COALESCE(v_quota_row.used_days, 0);
  ELSE
    v_current_used := 0;
  END IF;

  v_new_total := p_annual_quota_days + p_carry_over_days + p_adjustment_days;
  IF v_new_total < v_current_used THEN
    -- ZERO DML executed -> safe to RETURN error JSON.
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'QUOTA_BELOW_USED_DAYS',
      'quotaYear', p_quota_year,
      'newTotalDays', v_new_total,
      'usedDays', v_current_used,
      'message', format(
        'Total kuota (%s hari) tidak boleh lebih kecil dari CUTI yang sudah terpakai (%s hari).',
        v_new_total, v_current_used
      )
    );
  END IF;

  -- [LOCK 7] schedules: N/A

  -- DML: Never write used_days on INSERT (DEFAULT 0) or ON CONFLICT DO UPDATE.
  INSERT INTO public.staff_leave_quotas (
    id,
    user_id,
    quota_year,
    annual_quota_days,
    carry_over_days,
    adjustment_days,
    notes,
    updated_by_id,
    updated_by_name,
    created_at,
    updated_at
  )
  VALUES (
    COALESCE(v_quota_row.id, 'slq_' || substr(md5(v_clean_user_id || ':' || p_quota_year::text), 1, 18)),
    v_clean_user_id,
    p_quota_year,
    p_annual_quota_days,
    p_carry_over_days,
    p_adjustment_days,
    v_clean_notes,
    v_actor.id,
    v_actor_name,
    v_now,
    v_now
  )
  ON CONFLICT (user_id, quota_year) DO UPDATE
  SET
    annual_quota_days = EXCLUDED.annual_quota_days,
    carry_over_days = EXCLUDED.carry_over_days,
    adjustment_days = EXCLUDED.adjustment_days,
    notes = CASE WHEN p_notes IS NULL THEN staff_leave_quotas.notes ELSE EXCLUDED.notes END,
    updated_by_id = EXCLUDED.updated_by_id,
    updated_by_name = EXCLUDED.updated_by_name,
    updated_at = v_now
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object(
    'success', TRUE,
    'quota', to_jsonb(v_saved)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Privileges (strictly service_role only, matching Migration 028)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.morajaws_contractor_scope_matches(TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_staff_scope_matches(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_is_cuti_day_deductible(TEXT, TEXT, TEXT, TEXT, TEXT, DATE)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_approve_staff_leave_tx(TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_create_direct_staff_schedule_tx(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_upsert_staff_leave_quota_tx(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.morajaws_contractor_scope_matches(TEXT, TEXT, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_staff_scope_matches(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_is_cuti_day_deductible(TEXT, TEXT, TEXT, TEXT, TEXT, DATE)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_approve_staff_leave_tx(TEXT, TEXT, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_create_direct_staff_schedule_tx(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, TEXT, TEXT, JSONB)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.morajaws_upsert_staff_leave_quota_tx(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT)
  TO service_role;
