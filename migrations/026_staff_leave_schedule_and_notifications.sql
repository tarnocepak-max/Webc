-- =============================================================================
-- SUPERSEDED / DO NOT EXECUTE
-- File ini adalah draf awal yang DIGANTIKAN oleh kontrak skema kanonik aktif:
--   migrations/026_staff_leave_and_schedule_system.sql
-- Jangan jalankan file ini di Supabase production dan jangan daftarkan ke
-- server/migrationRunner.ts. Disimpan read-only sebagai arsip non-destruktif.
-- =============================================================================
-- MORAJAWS MIGRATION 026 (DRAFT - BELUM DIEKSEKUSI & BELUM DIDAFTARKAN)
-- STAFF LEAVE, SCHEDULE, HOLIDAYS, SELF-PROFILE & STAFF NOTIFICATIONS
-- =============================================================================
-- STATUS:
--   SUPERSEDED DRAFT. JANGAN DIJALANKAN DI PRODUCTION & JANGAN DIDAFTARKAN DI
--   server/migrationRunner.ts. Kontrak skema produksi berada pada:
--   migrations/026_staff_leave_and_schedule_system.sql.
--
-- ATURAN INTI YANG DIKODIFIKASIKAN DALAM DRAF INI:
--   1. Hanya request_type = 'CUTI' yang memotong public.staff_leave_quotas.
--      SAKIT, IZIN, dan LIBUR TIDAK pernah memotong kuota cuti
--      (dijamin oleh CHECK constraint + logika RPC).
--   2. Hari libur nasional / aktif (public.staff_holidays) dan hari libur
--      mingguan (weekly_off_days pada staff_leave_role_policies, default Minggu/DOW=0)
--      TIDAK dihitung sebagai hari cuti (effective_leave_days).
--   3. 4 Role Aktif MoraJaws (pasca Migrasi 017):
--      super_admin, dispatch, leader, installer.
--   4. Seluruh RPC mutasi menggunakan SECURITY DEFINER, SET search_path = public, pg_temp,
--      validasi actor + RBAC/scope, dan pg_advisory_xact_lock, serta REVOKE FROM PUBLIC/anon/authenticated
--      dan GRANT EXECUTE ONLY TO service_role.
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Kebijakan Cuti & Jadwal per Role (4 Role Utama)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_role_policies (
  role TEXT PRIMARY KEY
    CHECK (role IN ('super_admin', 'dispatch', 'leader', 'installer')),
  can_request_leave BOOLEAN NOT NULL DEFAULT TRUE,
  can_approve_roles JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(can_approve_roles) = 'array'),
  annual_cuti_quota INTEGER NOT NULL DEFAULT 12
    CHECK (annual_cuti_quota >= 0 AND annual_cuti_quota <= 60),
  min_notice_days INTEGER NOT NULL DEFAULT 1
    CHECK (min_notice_days >= 0 AND min_notice_days <= 30),
  max_consecutive_days INTEGER NOT NULL DEFAULT 14
    CHECK (max_consecutive_days >= 1 AND max_consecutive_days <= 60),
  auto_approve_self BOOLEAN NOT NULL DEFAULT FALSE,
  require_attachment_for_sakit BOOLEAN NOT NULL DEFAULT FALSE,
  weekly_off_days JSONB NOT NULL DEFAULT '[0]'::jsonb
    CHECK (jsonb_typeof(weekly_off_days) = 'array'),
  require_attendance_check_in BOOLEAN NOT NULL DEFAULT TRUE,
  allow_schedule_auto_generate BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.staff_leave_role_policies (
  role,
  can_request_leave,
  can_approve_roles,
  annual_cuti_quota,
  min_notice_days,
  max_consecutive_days,
  auto_approve_self,
  require_attachment_for_sakit,
  weekly_off_days,
  require_attendance_check_in,
  allow_schedule_auto_generate,
  description
)
VALUES
  (
    'super_admin',
    TRUE,
    '["super_admin","dispatch","leader","installer"]'::jsonb,
    12,
    0,
    30,
    TRUE,
    FALSE,
    '[0]'::jsonb,
    TRUE,
    TRUE,
    'Otoritas penuh kebijakan cuti/jadwal, approval lintas role, dan override penugasan WO saat darurat.'
  ),
  (
    'dispatch',
    TRUE,
    '["leader","installer"]'::jsonb,
    12,
    1,
    14,
    FALSE,
    FALSE,
    '[0]'::jsonb,
    TRUE,
    TRUE,
    'Koordinator operasional: dapat mengajukan cuti/izin, menyetujui pengajuan leader/installer, dan menyusun auto-generate jadwal.'
  ),
  (
    'leader',
    TRUE,
    '["installer"]'::jsonb,
    12,
    1,
    14,
    FALSE,
    FALSE,
    '[0]'::jsonb,
    TRUE,
    TRUE,
    'Koordinator lapangan: dapat mengajukan cuti/izin, menyetujui pengajuan installer satu contractor/area, dan preview/publish jadwal timnya.'
  ),
  (
    'installer',
    TRUE,
    '[]'::jsonb,
    12,
    1,
    14,
    FALSE,
    FALSE,
    '[0]'::jsonb,
    TRUE,
    FALSE,
    'Teknisi lapangan: dapat mengajukan cuti/sakit/izin/libur dan melihat jadwal serta kuota cuti pribadi.'
  )
ON CONFLICT (role) DO UPDATE SET
  can_request_leave = EXCLUDED.can_request_leave,
  can_approve_roles = EXCLUDED.can_approve_roles,
  annual_cuti_quota = EXCLUDED.annual_cuti_quota,
  min_notice_days = EXCLUDED.min_notice_days,
  max_consecutive_days = EXCLUDED.max_consecutive_days,
  auto_approve_self = EXCLUDED.auto_approve_self,
  require_attachment_for_sakit = EXCLUDED.require_attachment_for_sakit,
  weekly_off_days = EXCLUDED.weekly_off_days,
  require_attendance_check_in = EXCLUDED.require_attendance_check_in,
  allow_schedule_auto_generate = EXCLUDED.allow_schedule_auto_generate,
  description = EXCLUDED.description,
  updated_at = now();

-- -----------------------------------------------------------------------------
-- 2. Hari Libur Nasional / Perusahaan
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_holidays (
  holiday_date DATE PRIMARY KEY,
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  holiday_type TEXT NOT NULL DEFAULT 'national'
    CHECK (holiday_type IN ('national', 'company', 'joint_leave')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_holidays_active_date
  ON public.staff_holidays (holiday_date)
  WHERE is_active = TRUE;

-- -----------------------------------------------------------------------------
-- 3. Kuota Cuti Tahunan Staf (HANYA dipotong oleh request_type = 'CUTI')
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_quotas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  quota_year INTEGER NOT NULL CHECK (quota_year BETWEEN 2020 AND 2099),
  annual_quota INTEGER NOT NULL DEFAULT 12 CHECK (annual_quota >= 0),
  carried_over_days INTEGER NOT NULL DEFAULT 0 CHECK (carried_over_days >= 0),
  used_cuti_days INTEGER NOT NULL DEFAULT 0 CHECK (used_cuti_days >= 0),
  pending_cuti_days INTEGER NOT NULL DEFAULT 0 CHECK (pending_cuti_days >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_staff_leave_quotas_user_year UNIQUE (user_id, quota_year),
  CONSTRAINT chk_staff_leave_quotas_within_limit CHECK (
    used_cuti_days <= annual_quota + carried_over_days
  )
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_quotas_user_year
  ON public.staff_leave_quotas (user_id, quota_year DESC);

-- -----------------------------------------------------------------------------
-- 4. Pengajuan Cuti / Sakit / Izin / Libur
--    PENTING: CHECK constraint menjamin SAKIT/IZIN/LIBUR tidak pernah memotong kuota
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  requester_name TEXT NOT NULL,
  requester_role TEXT NOT NULL
    CHECK (requester_role IN ('super_admin', 'dispatch', 'leader', 'installer')),
  contractor TEXT,
  contractor_id TEXT,
  area TEXT,
  request_type TEXT NOT NULL
    CHECK (request_type IN ('CUTI', 'SAKIT', 'IZIN', 'LIBUR')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_calendar_days INTEGER NOT NULL CHECK (total_calendar_days >= 1),
  effective_leave_days INTEGER NOT NULL CHECK (effective_leave_days >= 0),
  quota_deducted_days INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 3),
  attachment_url TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  approver_id TEXT,
  approver_name TEXT,
  approver_role TEXT,
  decision_notes TEXT,
  decided_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_leave_dates_order CHECK (end_date >= start_date),
  CONSTRAINT chk_staff_leave_only_cuti_deducts_quota CHECK (
    (request_type = 'CUTI' AND quota_deducted_days >= 0 AND quota_deducted_days <= effective_leave_days)
    OR
    (request_type IN ('SAKIT', 'IZIN', 'LIBUR') AND quota_deducted_days = 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_user_dates
  ON public.staff_leave_requests (user_id, start_date, end_date, status);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_status_created
  ON public.staff_leave_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_scope
  ON public.staff_leave_requests (contractor_id, area, status);

-- -----------------------------------------------------------------------------
-- 5. Jadwal Operasional & Libur Staf
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  schedule_date DATE NOT NULL,
  shift_status TEXT NOT NULL
    CHECK (shift_status IN ('WORK', 'OFF_WEEKLY', 'HOLIDAY', 'CUTI', 'SAKIT', 'IZIN', 'LIBUR')),
  shift_code TEXT NOT NULL DEFAULT 'REGULER',
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'auto_generate', 'leave_approval', 'holiday_sync')),
  publish_status TEXT NOT NULL DEFAULT 'published'
    CHECK (publish_status IN ('draft', 'published')),
  leave_request_id UUID REFERENCES public.staff_leave_requests(id) ON DELETE SET NULL,
  contractor TEXT,
  contractor_id TEXT,
  area TEXT,
  notes TEXT,
  created_by TEXT,
  published_by TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_staff_schedules_user_date UNIQUE (user_id, schedule_date)
);

CREATE INDEX IF NOT EXISTS idx_staff_schedules_date_status
  ON public.staff_schedules (schedule_date, shift_status, publish_status);

CREATE INDEX IF NOT EXISTS idx_staff_schedules_leave_req
  ON public.staff_schedules (leave_request_id)
  WHERE leave_request_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6. Notifikasi Staf (Sinkronisasi via /api/sync/delta)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL CHECK (
    notification_type IN (
      'LEAVE_REQUEST_SUBMITTED',
      'LEAVE_REQUEST_APPROVED',
      'LEAVE_REQUEST_REJECTED',
      'LEAVE_REQUEST_CANCELLED',
      'SCHEDULE_PUBLISHED',
      'WO_ASSIGNMENT_OVERRIDE',
      'GENERAL'
    )
  ),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_notifications_user_updated
  ON public.staff_notifications (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_notifications_user_unread
  ON public.staff_notifications (user_id, is_read, created_at DESC)
  WHERE is_read = FALSE;

-- -----------------------------------------------------------------------------
-- 7. Audit Override Penugasan WO pada Teknisi Sedang Cuti/Libur (Superadmin Only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wo_assignment_leave_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id TEXT NOT NULL,
  wo_number TEXT,
  installer_id TEXT NOT NULL,
  installer_name TEXT,
  appointment_date DATE NOT NULL,
  conflict_type TEXT NOT NULL,
  leave_request_id UUID REFERENCES public.staff_leave_requests(id) ON DELETE SET NULL,
  override_reason TEXT NOT NULL CHECK (length(btrim(override_reason)) >= 5),
  overridden_by_id TEXT NOT NULL,
  overridden_by_name TEXT NOT NULL,
  overridden_by_role TEXT NOT NULL CHECK (overridden_by_role = 'super_admin'),
  action_type TEXT NOT NULL CHECK (action_type IN ('assign', 'reassign', 'bulk_reassign')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wo_leave_overrides_wo_date
  ON public.wo_assignment_leave_overrides (work_order_id, appointment_date DESC);

-- -----------------------------------------------------------------------------
-- 8. Helper SQL: Hitung Hari Cuti Efektif (Exclude Libur Nasional & Libur Mingguan)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_count_effective_leave_days(
  p_user_id TEXT,
  p_start_date DATE,
  p_end_date DATE,
  p_weekly_off_days JSONB DEFAULT '[0]'::jsonb
)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_d DATE;
  v_dow INTEGER;
  v_is_weekly_off BOOLEAN;
  v_is_holiday BOOLEAN;
  v_count INTEGER := 0;
BEGIN
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RETURN 0;
  END IF;

  v_d := p_start_date;
  WHILE v_d <= p_end_date LOOP
    v_dow := EXTRACT(DOW FROM v_d)::INTEGER;

    -- Cek apakah hari libur mingguan sesuai policy role (default: 0 = Minggu)
    -- atau terdapat jadwal eksplisit OFF_WEEKLY untuk tanggal tersebut.
    v_is_weekly_off := EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(COALESCE(p_weekly_off_days, '[0]'::jsonb)) elem
      WHERE elem::INTEGER = v_dow
    ) OR EXISTS (
      SELECT 1
      FROM public.staff_schedules s
      WHERE s.user_id = p_user_id
        AND s.schedule_date = v_d
        AND s.publish_status = 'published'
        AND s.shift_status = 'OFF_WEEKLY'
    );

    -- Cek apakah hari libur nasional/perusahaan aktif
    v_is_holiday := EXISTS (
      SELECT 1
      FROM public.staff_holidays h
      WHERE h.holiday_date = v_d
        AND h.is_active = TRUE
    );

    IF NOT v_is_weekly_off AND NOT v_is_holiday THEN
      v_count := v_count + 1;
    END IF;

    v_d := v_d + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. RPC Transaksional: Approve Pengajuan Cuti / Sakit / Izin / Libur
--    - SET search_path = public, pg_temp
--    - Validasi actor (aktif, tidak terhapus, role policy, anti-self-approve
--      kecuali auto_approve_self, serta scope contractor/area bagi Leader)
--    - Advisory lock pada request_id dan (user_id + tahun)
--    - Hanya CUTI yang memotong staff_leave_quotas (SAKIT/IZIN/LIBUR = 0)
--    - Hari libur nasional & hari libur mingguan tidak dihitung sebagai hari cuti
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.morajaws_approve_leave_request_tx(
  p_request_id UUID,
  p_actor_id TEXT,
  p_decision_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_req public.staff_leave_requests%ROWTYPE;
  v_actor public.users%ROWTYPE;
  v_requester public.users%ROWTYPE;
  v_actor_policy public.staff_leave_role_policies%ROWTYPE;
  v_requester_policy public.staff_leave_role_policies%ROWTYPE;
  v_quota public.staff_leave_quotas%ROWTYPE;
  v_year INTEGER;
  v_effective_days INTEGER := 0;
  v_deduct_days INTEGER := 0;
  v_remaining INTEGER := 0;
  v_d DATE;
  v_dow INTEGER;
  v_is_weekly_off BOOLEAN;
  v_is_holiday BOOLEAN;
  v_shift_status TEXT;
BEGIN
  IF p_request_id IS NULL OR btrim(COALESCE(p_actor_id, '')) = '' THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'httpStatus', 400,
      'code', 'INVALID_INPUT',
      'message', 'ID pengajuan dan ID actor wajib diisi.'
    );
  END IF;

  -- Advisory lock transaksi pada request_id untuk mencegah double-approval konkuren
  PERFORM pg_advisory_xact_lock(hashtext('morajaws_leave_req:' || p_request_id::text));

  -- 1. Validasi actor dari tabel authoritative public.users
  SELECT * INTO v_actor
  FROM public.users
  WHERE id = btrim(p_actor_id)
  LIMIT 1;

  IF NOT FOUND OR COALESCE(v_actor.is_deleted, FALSE) = TRUE OR COALESCE(v_actor.active, FALSE) = FALSE THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'httpStatus', 403,
      'code', 'ACTOR_INVALID_OR_INACTIVE',
      'message', 'Akses Ditolak: Akun penyetuju tidak ditemukan atau tidak aktif.'
    );
  END IF;

  -- 2. Ambil & kunci baris pengajuan
  SELECT * INTO v_req
  FROM public.staff_leave_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'httpStatus', 404,
      'code', 'LEAVE_REQUEST_NOT_FOUND',
      'message', 'Pengajuan cuti/izin tidak ditemukan.'
    );
  END IF;

  IF v_req.status <> 'PENDING' THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'httpStatus', 409,
      'code', 'INVALID_REQUEST_STATUS',
      'message', format('Pengajuan sudah berstatus %s dan tidak dapat disetujui ulang.', v_req.status)
    );
  END IF;

  -- 3. Ambil policy role actor & requester
  SELECT * INTO v_actor_policy
  FROM public.staff_leave_role_policies
  WHERE role = v_actor.role
  LIMIT 1;

  IF NOT FOUND OR NOT (v_actor_policy.can_approve_roles ? v_req.requester_role) THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'httpStatus', 403,
      'code', 'FORBIDDEN_APPROVAL_ROLE',
      'message', format('Role %s tidak berwenang menyetujui pengajuan dari role %s.', v_actor.role, v_req.requester_role)
    );
  END IF;

  -- Blokir self-approval kecuali auto_approve_self = TRUE (khusus super_admin)
  IF v_actor.id = v_req.user_id AND NOT COALESCE(v_actor_policy.auto_approve_self, FALSE) THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'httpStatus', 403,
      'code', 'SELF_APPROVAL_FORBIDDEN',
      'message', 'Pengguna tidak diperbolehkan menyetujui pengajuan cuti/izin miliknya sendiri.'
    );
  END IF;

  -- Ambil data requester & validasi scope contractor/area bila actor adalah leader
  SELECT * INTO v_requester
  FROM public.users
  WHERE id = v_req.user_id
  LIMIT 1;

  IF v_actor.role = 'leader' THEN
    IF COALESCE(NULLIF(btrim(v_actor.contractor_id), ''), lower(btrim(COALESCE(v_actor.contractor, ''))))
       IS DISTINCT FROM
       COALESCE(NULLIF(btrim(v_requester.contractor_id), ''), lower(btrim(COALESCE(v_requester.contractor, '')))) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'httpStatus', 403,
        'code', 'SCOPE_MISMATCH',
        'message', 'Akses Ditolak: Pengajuan berada di luar cakupan contractor Anda.'
      );
    END IF;

    IF btrim(COALESCE(v_actor.area, '')) <> '' AND btrim(COALESCE(v_requester.area, '')) <> ''
       AND lower(btrim(v_actor.area)) <> lower(btrim(v_requester.area)) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'httpStatus', 403,
        'code', 'SCOPE_MISMATCH',
        'message', 'Akses Ditolak: Pengajuan berada di luar cakupan area Anda.'
      );
    END IF;
  END IF;

  SELECT * INTO v_requester_policy
  FROM public.staff_leave_role_policies
  WHERE role = v_req.requester_role
  LIMIT 1;

  v_year := EXTRACT(YEAR FROM v_req.start_date)::INTEGER;

  -- Advisory lock per-user + tahun untuk menjaga atomisitas kuota cuti & jadwal
  PERFORM pg_advisory_xact_lock(hashtext('morajaws_leave_user:' || v_req.user_id || ':' || v_year::text));

  -- 4. Hitung ulang hari efektif (mengabaikan hari libur nasional & hari libur mingguan)
  v_effective_days := public.morajaws_count_effective_leave_days(
    v_req.user_id,
    v_req.start_date,
    v_req.end_date,
    COALESCE(v_requester_policy.weekly_off_days, '[0]'::jsonb)
  );

  -- 5. HANYA request_type = 'CUTI' yang memotong staff_leave_quotas!
  --    SAKIT, IZIN, dan LIBUR selalu memiliki v_deduct_days = 0.
  IF v_req.request_type = 'CUTI' THEN
    INSERT INTO public.staff_leave_quotas (
      user_id, quota_year, annual_quota, carried_over_days, used_cuti_days, pending_cuti_days, updated_at
    ) VALUES (
      v_req.user_id,
      v_year,
      COALESCE(v_requester_policy.annual_cuti_quota, 12),
      0,
      0,
      0,
      v_now
    )
    ON CONFLICT (user_id, quota_year) DO NOTHING;

    SELECT * INTO v_quota
    FROM public.staff_leave_quotas
    WHERE user_id = v_req.user_id
      AND quota_year = v_year
    FOR UPDATE;

    v_deduct_days := v_effective_days;
    v_remaining := (v_quota.annual_quota + v_quota.carried_over_days) - v_quota.used_cuti_days;

    IF v_deduct_days > v_remaining THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'httpStatus', 409,
        'code', 'INSUFFICIENT_CUTI_QUOTA',
        'message', format('Sisa kuota CUTI (%s hari) tidak mencukupi untuk %s hari efektif.', v_remaining, v_deduct_days)
      );
    END IF;

    UPDATE public.staff_leave_quotas
    SET
      used_cuti_days = used_cuti_days + v_deduct_days,
      pending_cuti_days = GREATEST(0, pending_cuti_days - LEAST(pending_cuti_days, v_req.effective_leave_days)),
      updated_at = v_now
    WHERE id = v_quota.id;
  ELSE
    -- SAKIT / IZIN / LIBUR tidak pernah memotong staff_leave_quotas
    v_deduct_days := 0;
  END IF;

  -- 6. Perbarui status pengajuan menjadi APPROVED
  UPDATE public.staff_leave_requests
  SET
    effective_leave_days = v_effective_days,
    quota_deducted_days = v_deduct_days,
    status = 'APPROVED',
    approver_id = v_actor.id,
    approver_name = v_actor.name,
    approver_role = v_actor.role,
    decision_notes = NULLIF(btrim(COALESCE(p_decision_notes, '')), ''),
    decided_at = v_now,
    updated_at = v_now
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  -- 7. Sinkronisasi jadwal staff_schedules sepanjang rentang tanggal
  v_d := v_req.start_date;
  WHILE v_d <= v_req.end_date LOOP
    v_dow := EXTRACT(DOW FROM v_d)::INTEGER;
    v_is_weekly_off := EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(COALESCE(v_requester_policy.weekly_off_days, '[0]'::jsonb)) elem
      WHERE elem::INTEGER = v_dow
    );
    v_is_holiday := EXISTS (
      SELECT 1 FROM public.staff_holidays h WHERE h.holiday_date = v_d AND h.is_active = TRUE
    );

    IF v_is_holiday THEN
      v_shift_status := 'HOLIDAY';
    ELSIF v_is_weekly_off THEN
      v_shift_status := 'OFF_WEEKLY';
    ELSE
      v_shift_status := v_req.request_type;
    END IF;

    INSERT INTO public.staff_schedules (
      user_id, schedule_date, shift_status, shift_code, source, publish_status,
      leave_request_id, contractor, contractor_id, area, notes, created_by, published_by, published_at, updated_at
    ) VALUES (
      v_req.user_id, v_d, v_shift_status, v_shift_status, 'leave_approval', 'published',
      v_req.id, v_req.contractor, v_req.contractor_id, v_req.area, v_req.reason, v_actor.id, v_actor.id, v_now, v_now
    )
    ON CONFLICT (user_id, schedule_date) DO UPDATE SET
      shift_status = EXCLUDED.shift_status,
      shift_code = EXCLUDED.shift_code,
      source = 'leave_approval',
      publish_status = 'published',
      leave_request_id = EXCLUDED.leave_request_id,
      notes = EXCLUDED.notes,
      published_by = EXCLUDED.published_by,
      published_at = EXCLUDED.published_at,
      updated_at = v_now;

    v_d := v_d + 1;
  END LOOP;

  -- 8. Kirim notifikasi ke pemohon (untuk delta sync staff_notifications)
  INSERT INTO public.staff_notifications (
    user_id, notification_type, title, message, reference_type, reference_id, metadata, created_at, updated_at
  ) VALUES (
    v_req.user_id,
    'LEAVE_REQUEST_APPROVED',
    format('Pengajuan %s Disetujui', v_req.request_type),
    format('Pengajuan %s (%s s/d %s, %s hari efektif) telah disetujui oleh %s.', v_req.request_type, v_req.start_date, v_req.end_date, v_effective_days, v_actor.name),
    'leave_request',
    v_req.id::text,
    jsonb_build_object(
      'requestType', v_req.request_type,
      'effectiveLeaveDays', v_effective_days,
      'quotaDeductedDays', v_deduct_days,
      'approverId', v_actor.id,
      'approverName', v_actor.name
    ),
    v_now,
    v_now
  );

  -- 9. Audit log internal
  INSERT INTO public.audit_logs (
    id, action, entity, entity_id, details, performed_by_id, performed_by, user_role, metadata, event_at
  ) VALUES (
    'aud_lv_app_' || substr(md5(random()::text || clock_timestamp()::text), 1, 14),
    'STAFF_LEAVE_APPROVED',
    'staff_leave_requests',
    v_req.id::text,
    format('%s menyetujui %s untuk %s (%s - %s, potong kuota=%s hari)', v_actor.name, v_req.request_type, v_req.requester_name, v_req.start_date, v_req.end_date, v_deduct_days),
    v_actor.id,
    v_actor.name,
    v_actor.role,
    jsonb_build_object('requestId', v_req.id, 'requestType', v_req.request_type, 'quotaDeductedDays', v_deduct_days),
    v_now
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'request', to_jsonb(v_req),
    'effectiveLeaveDays', v_effective_days,
    'quotaDeductedDays', v_deduct_days
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. Row Level Security & Function Privileges
-- -----------------------------------------------------------------------------
ALTER TABLE public.staff_leave_role_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_leave_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wo_assignment_leave_overrides ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_leave_role_policies FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_holidays FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_leave_quotas FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_leave_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_schedules FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_notifications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.wo_assignment_leave_overrides FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.staff_leave_role_policies TO service_role;
GRANT ALL ON public.staff_holidays TO service_role;
GRANT ALL ON public.staff_leave_quotas TO service_role;
GRANT ALL ON public.staff_leave_requests TO service_role;
GRANT ALL ON public.staff_schedules TO service_role;
GRANT ALL ON public.staff_notifications TO service_role;
GRANT ALL ON public.wo_assignment_leave_overrides TO service_role;

REVOKE ALL ON FUNCTION public.morajaws_count_effective_leave_days(TEXT, DATE, DATE, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.morajaws_count_effective_leave_days(TEXT, DATE, DATE, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.morajaws_approve_leave_request_tx(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.morajaws_approve_leave_request_tx(UUID, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
