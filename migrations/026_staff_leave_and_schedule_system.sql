-- =============================================================================
-- MORAJAWS MIGRATION 026: STAFF LEAVE, SCHEDULE, PROFILE & IN-APP NOTIFICATIONS
-- Target Platform: Supabase PostgreSQL (MoraJaws Custom Auth + Express Proxy)
-- Business Timezone: Asia/Jakarta (WIB)
--
-- IMPORTANT SAFETY & GOVERNANCE NOTES:
--   - DRAFT FOR PHASE 2 REVIEW ONLY. DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL.
--   - DO NOT REGISTER IN server/migrationRunner.ts (FORWARD_MIGRATIONS) YET.
--   - FORWARD-ONLY & IDEMPOTENT (safe to re-run; zero DROP TABLE / DROP COLUMN /
--     TRUNCATE / DELETE of production data).
--   - Preserves all existing roles, users, work_orders, staff_attendance,
--     staff_presence, and existing 'manage_leader_schedule' permission intact.
--   - Uses MoraJaws Custom Auth architecture (public.users + session_version;
--     ZERO dependency on Supabase auth.users / auth_user_id).
--
-- Scope:
--   1. public.staff_leave_role_policies  : Dynamic role policy matrix + annual quota default
--   2. public.staff_leave_quotas         : Annual leave quota per staff per year (default 12)
--   3. public.staff_leave_schedule_rules : Auto-schedule rules (weekly off, fixed/rotating, min active, max off)
--   4. public.staff_national_holidays    : National / joint / company holidays (super_admin managed)
--   5. public.staff_leave_requests       : Leave/Izin/Cuti/Sakit & direct schedules
--   6. public.staff_work_schedules       : Canonical per-WIB-DATE approved schedule ledger
--   7. public.staff_notifications        : Persistent in-app notifications (/api/sync/delta)
--   8. public.users (additive)           : Profile timestamps & non-destructive unique index check
--   9. public.assignment_history (add.)  : Leave override audit columns (Superadmin only)
--  10. Additive permissions              : Separate from 'manage_leader_schedule'
--  11. Scope helper & Atomic RPCs        : In-DB actor_id, policy scope, self-approval & conflict validation
--  12. Strict deny-by-default RLS        : service_role only (Express Backend Proxy)
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Ensure pgcrypto extension exists for UUID generation if needed
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. public.staff_leave_role_policies
--    Dynamic authorization matrix backed by public.roles(code).
--    Includes per-role default annual_leave_quota_days (default 12 days/year).
--    Managed by super_admin without custom role-creation forms.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_role_policies (
  role_code TEXT PRIMARY KEY
    REFERENCES public.roles(code) ON UPDATE CASCADE ON DELETE CASCADE,
  is_leave_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  can_request_own_leave BOOLEAN NOT NULL DEFAULT TRUE,
  can_be_scheduled BOOLEAN NOT NULL DEFAULT TRUE,
  can_approve_subordinates BOOLEAN NOT NULL DEFAULT FALSE,
  approver_scope TEXT NOT NULL DEFAULT 'none'
    CHECK (approver_scope IN ('none', 'contractor_area', 'global')),
  target_roles JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(target_roles) = 'array'),
  auto_approve_own_request BOOLEAN NOT NULL DEFAULT FALSE,
  auto_approve_direct_schedule BOOLEAN NOT NULL DEFAULT FALSE,
  can_override_wo_leave_block BOOLEAN NOT NULL DEFAULT FALSE,
  exempt_attendance_when_approved BOOLEAN NOT NULL DEFAULT TRUE,
  annual_leave_quota_days INTEGER NOT NULL DEFAULT 12
    CHECK (annual_leave_quota_days >= 0 AND annual_leave_quota_days <= 365),
  notes TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_leave_role_policies_scope_consistency CHECK (
    (can_approve_subordinates = FALSE AND approver_scope = 'none')
    OR (can_approve_subordinates = TRUE AND approver_scope IN ('contractor_area', 'global'))
  )
);

ALTER TABLE public.staff_leave_role_policies
  ADD COLUMN IF NOT EXISTS annual_leave_quota_days INTEGER NOT NULL DEFAULT 12;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_staff_leave_role_policies_annual_quota'
      AND conrelid = 'public.staff_leave_role_policies'::regclass
  ) THEN
    ALTER TABLE public.staff_leave_role_policies
      ADD CONSTRAINT chk_staff_leave_role_policies_annual_quota
      CHECK (annual_leave_quota_days >= 0 AND annual_leave_quota_days <= 365);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_staff_leave_role_policies_enabled
  ON public.staff_leave_role_policies (is_leave_enabled, can_approve_subordinates);

-- Seed approved Phase 1 matrix ONLY for roles that exist in public.roles.
-- Preserves any operator customization via ON CONFLICT DO NOTHING.
INSERT INTO public.staff_leave_role_policies (
  role_code,
  is_leave_enabled,
  can_request_own_leave,
  can_be_scheduled,
  can_approve_subordinates,
  approver_scope,
  target_roles,
  auto_approve_own_request,
  auto_approve_direct_schedule,
  can_override_wo_leave_block,
  exempt_attendance_when_approved,
  annual_leave_quota_days,
  notes,
  updated_by
)
SELECT
  r.code,
  CASE
    WHEN r.code IN ('super_admin', 'leader', 'dispatch', 'installer') THEN TRUE
    ELSE FALSE
  END,
  CASE
    WHEN r.code IN ('super_admin', 'leader', 'dispatch', 'installer') THEN TRUE
    ELSE FALSE
  END,
  CASE
    WHEN r.code IN ('super_admin', 'leader', 'dispatch', 'installer') THEN TRUE
    ELSE FALSE
  END,
  CASE
    WHEN r.code IN ('super_admin', 'leader') THEN TRUE
    ELSE FALSE
  END,
  CASE
    WHEN r.code = 'super_admin' THEN 'global'
    WHEN r.code = 'leader' THEN 'contractor_area'
    ELSE 'none'
  END,
  CASE
    WHEN r.code = 'super_admin' THEN '["super_admin", "dispatch", "leader", "installer"]'::jsonb
    WHEN r.code = 'leader' THEN '["installer"]'::jsonb
    ELSE '[]'::jsonb
  END,
  (r.code = 'super_admin'),
  (r.code IN ('super_admin', 'leader')),
  (r.code = 'super_admin'),
  TRUE,
  12,
  CASE
    WHEN r.code = 'super_admin' THEN 'Otoritas global: auto-approve pribadi (audit log), approve lintas role, dan override blokir WO dengan alasan wajib.'
    WHEN r.code = 'leader' THEN 'Mengatur/approve jadwal libur & izin installer dalam cakupan kontraktor + area terdaftar; pengajuan pribadi disetujui Superadmin.'
    WHEN r.code = 'dispatch' THEN 'Pengajuan libur/izin pribadi melalui persetujuan Superadmin.'
    WHEN r.code = 'installer' THEN 'Pengajuan libur/izin/cuti/sakit pribadi melalui persetujuan Leader (scope contractor+area) atau Superadmin.'
    ELSE 'Role non-aktif untuk jadwal cuti/libur; dapat diaktifkan Superadmin via kebijakan role tanpa form kode role baru.'
  END,
  'System Migration 026'
FROM public.roles r
ON CONFLICT (role_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. public.staff_leave_quotas
--    Per-staff annual leave quota ledger / override (default 12 days/year).
--    Configurable by super_admin; falls back to staff_leave_role_policies.annual_leave_quota_days
--    when a staff does not have an explicit per-year row.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_quotas (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  quota_year INTEGER NOT NULL CHECK (quota_year BETWEEN 2020 AND 2100),
  annual_quota_days INTEGER NOT NULL DEFAULT 12
    CHECK (annual_quota_days >= 0 AND annual_quota_days <= 365),
  carry_over_days INTEGER NOT NULL DEFAULT 0
    CHECK (carry_over_days >= 0 AND carry_over_days <= 365),
  adjustment_days INTEGER NOT NULL DEFAULT 0
    CHECK (adjustment_days BETWEEN -365 AND 365),
  used_days INTEGER NOT NULL DEFAULT 0
    CHECK (used_days >= 0 AND used_days <= 365),
  notes TEXT,
  updated_by_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_staff_leave_quotas_user_year UNIQUE (user_id, quota_year)
);

ALTER TABLE public.staff_leave_quotas
  ADD COLUMN IF NOT EXISTS used_days INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_staff_leave_quotas_year_user
  ON public.staff_leave_quotas (quota_year DESC, user_id);

-- -----------------------------------------------------------------------------
-- 3. public.staff_leave_schedule_rules
--    Automatic off-day & capacity guard rules configurable by super_admin:
--      - weekly_off_days: default 1 day/week
--      - rotation_mode: 'fixed' (tetap) or 'rotating' (rotasi)
--      - min_active_staff: minimal active staff per contractor/area
--      - max_concurrent_off: maximal concurrent off-day/leave staff
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_schedule_rules (
  id TEXT PRIMARY KEY,
  rule_name TEXT NOT NULL CHECK (btrim(rule_name) <> ''),
  scope_type TEXT NOT NULL DEFAULT 'global'
    CHECK (scope_type IN ('global', 'role', 'contractor', 'contractor_area')),
  role_code TEXT REFERENCES public.roles(code) ON UPDATE CASCADE ON DELETE CASCADE,
  contractor_id TEXT REFERENCES public.contractors(id) ON DELETE SET NULL,
  contractor_name TEXT,
  area TEXT,
  weekly_off_days INTEGER NOT NULL DEFAULT 1
    CHECK (weekly_off_days BETWEEN 0 AND 7),
  rotation_mode TEXT NOT NULL DEFAULT 'fixed'
    CHECK (rotation_mode IN ('fixed', 'rotating')),
  fixed_weekdays JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(fixed_weekdays) = 'array'),
  rotation_cycle_days INTEGER NOT NULL DEFAULT 7
    CHECK (rotation_cycle_days BETWEEN 1 AND 31),
  min_active_staff INTEGER NOT NULL DEFAULT 1
    CHECK (min_active_staff >= 0 AND min_active_staff <= 1000),
  max_concurrent_off INTEGER NOT NULL DEFAULT 1
    CHECK (max_concurrent_off >= 0 AND max_concurrent_off <= 1000),
  respect_national_holidays BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 100 CHECK (priority >= 0),
  notes TEXT,
  updated_by_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_leave_schedule_rules_scope CHECK (
    (scope_type = 'global')
    OR (scope_type = 'role' AND role_code IS NOT NULL)
    OR (scope_type = 'contractor' AND (contractor_id IS NOT NULL OR NULLIF(btrim(COALESCE(contractor_name, '')), '') IS NOT NULL))
    OR (scope_type = 'contractor_area' AND (contractor_id IS NOT NULL OR NULLIF(btrim(COALESCE(contractor_name, '')), '') IS NOT NULL) AND NULLIF(btrim(COALESCE(area, '')), '') IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_schedule_rules_active_scope
  ON public.staff_leave_schedule_rules (is_active, scope_type, priority ASC);

CREATE INDEX IF NOT EXISTS idx_staff_leave_schedule_rules_contractor_area
  ON public.staff_leave_schedule_rules (contractor_id, lower(btrim(COALESCE(area, ''))))
  WHERE is_active = TRUE;

-- Seed 1 default global rule idempotently (operator/super_admin can edit or add overrides)
INSERT INTO public.staff_leave_schedule_rules (
  id,
  rule_name,
  scope_type,
  weekly_off_days,
  rotation_mode,
  fixed_weekdays,
  rotation_cycle_days,
  min_active_staff,
  max_concurrent_off,
  respect_national_holidays,
  is_active,
  priority,
  notes,
  updated_by_name
)
VALUES (
  'rule_global_default',
  'Aturan Default Penjadwalan Otomatis Global',
  'global',
  1,
  'fixed',
  '[0]'::jsonb,
  7,
  1,
  1,
  TRUE,
  TRUE,
  1000,
  'Default: 1 hari libur/minggu, mode tetap (dapat diubah ke rotasi oleh Superadmin), minimal 1 staff aktif dan maksimal 1 libur bersamaan per contractor/area.',
  'System Migration 026'
)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. public.staff_national_holidays
--    National holidays / joint leave / company holidays managed by super_admin.
--    Pure DATE (Asia/Jakarta WIB). Zero hardcoded dummy holiday rows seeded.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_national_holidays (
  id TEXT PRIMARY KEY,
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  holiday_type TEXT NOT NULL DEFAULT 'national_holiday'
    CHECK (holiday_type IN ('national_holiday', 'joint_leave', 'company_holiday')),
  is_paid_leave BOOLEAN NOT NULL DEFAULT TRUE,
  deduct_annual_quota BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  applicable_roles JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(applicable_roles) = 'array'),
  notes TEXT,
  created_by_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  created_by_name TEXT,
  updated_by_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_national_holidays_active_date
  ON public.staff_national_holidays (holiday_date)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_staff_national_holidays_date
  ON public.staff_national_holidays (holiday_date ASC, is_active);

-- -----------------------------------------------------------------------------
-- 5. public.staff_leave_requests
--    Stores leave/izin/cuti/sakit requests and direct leader/super_admin schedules.
--    All business dates are pure DATE (Asia/Jakarta WIB) to avoid UTC day-shift.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_leave_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  user_name_snapshot TEXT NOT NULL,
  user_role_snapshot TEXT NOT NULL,
  contractor_id_snapshot TEXT,
  contractor_snapshot TEXT,
  area_snapshot TEXT,
  entry_source TEXT NOT NULL DEFAULT 'self_request'
    CHECK (entry_source IN ('self_request', 'leader_schedule', 'admin_schedule', 'auto')),
  leave_type TEXT NOT NULL
    CHECK (leave_type IN ('LIBUR', 'IZIN', 'CUTI', 'SAKIT')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days INTEGER GENERATED ALWAYS AS ((end_date - start_date) + 1) STORED,
  quota_deducted_days INTEGER NOT NULL DEFAULT 0
    CHECK (quota_deducted_days >= 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  submitted_by_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  submitted_by_name TEXT NOT NULL,
  submitted_by_role TEXT NOT NULL,
  approver_id TEXT REFERENCES public.users(id) ON DELETE RESTRICT,
  approver_name TEXT,
  approver_role TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by_id TEXT REFERENCES public.users(id) ON DELETE RESTRICT,
  rejected_by_name TEXT,
  rejected_by_role TEXT,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  cancelled_by_id TEXT REFERENCES public.users(id) ON DELETE RESTRICT,
  cancelled_by_name TEXT,
  cancelled_by_role TEXT,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  auto_approved BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_leave_requests_date_range CHECK (end_date >= start_date),
  CONSTRAINT chk_staff_leave_requests_max_span CHECK ((end_date - start_date) <= 90),
  CONSTRAINT chk_staff_leave_requests_reason_nonempty CHECK (btrim(reason) <> ''),
  CONSTRAINT chk_staff_leave_requests_quota_only_cuti CHECK (
    leave_type = 'CUTI' OR quota_deducted_days = 0
  ),
  CONSTRAINT chk_staff_leave_requests_rejection_reason CHECK (
    status <> 'REJECTED'
    OR (rejection_reason IS NOT NULL AND btrim(rejection_reason) <> '')
  )
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_user_dates
  ON public.staff_leave_requests (user_id, start_date DESC, end_date DESC);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_status_dates
  ON public.staff_leave_requests (status, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_scope
  ON public.staff_leave_requests (contractor_snapshot, area_snapshot, status, start_date);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_updated_at
  ON public.staff_leave_requests (updated_at DESC);

-- -----------------------------------------------------------------------------
-- 6. public.staff_work_schedules
--    Canonical daily resolved ledger (1 row per active APPROVED staff/WIB date).
--    Used for O(1) lookup on:
--      - Attendance check-in selfie exemption (todayWIB)
--      - WO assign/reassign 409 conflict guard (appointmentDate)
--      - Staff schedule calendar views & quota consumption calculation
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_work_schedules (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES public.staff_leave_requests(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  schedule_date DATE NOT NULL,
  leave_type TEXT NOT NULL
    CHECK (leave_type IN ('LIBUR', 'IZIN', 'CUTI', 'SAKIT')),
  deducts_quota BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'APPROVED'
    CHECK (status IN ('APPROVED', 'CANCELLED', 'SUPERSEDED')),
  source TEXT NOT NULL DEFAULT 'leave_request'
    CHECK (source IN ('leave_request', 'leader_schedule', 'admin_schedule', 'auto')),
  superseded_by_request_id TEXT REFERENCES public.staff_leave_requests(id) ON DELETE SET NULL,
  contractor_id_snapshot TEXT,
  contractor_snapshot TEXT,
  area_snapshot TEXT,
  notes TEXT,
  approved_by_id TEXT REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_work_schedules_deducts_quota_only_cuti CHECK (
    leave_type = 'CUTI' OR deducts_quota = FALSE
  )
);

ALTER TABLE public.staff_work_schedules
  ADD COLUMN IF NOT EXISTS superseded_by_request_id TEXT REFERENCES public.staff_leave_requests(id) ON DELETE SET NULL;

-- Guarantees strictly zero overlapping APPROVED leave/off-day entries per user & WIB date
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_work_schedules_active_user_date
  ON public.staff_work_schedules (user_id, schedule_date)
  WHERE status = 'APPROVED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_work_schedules_request_date
  ON public.staff_work_schedules (request_id, schedule_date);

CREATE INDEX IF NOT EXISTS idx_staff_work_schedules_date_status
  ON public.staff_work_schedules (schedule_date, status, leave_type);

CREATE INDEX IF NOT EXISTS idx_staff_work_schedules_user_active_date
  ON public.staff_work_schedules (user_id, schedule_date DESC)
  WHERE status = 'APPROVED';

CREATE INDEX IF NOT EXISTS idx_staff_work_schedules_updated_at
  ON public.staff_work_schedules (updated_at DESC);

-- -----------------------------------------------------------------------------
-- 7. public.staff_notifications
--    Persistent Postgres notification inbox synced across devices via
--    /api/sync/delta (watermark on updated_at) and SSE on persistent servers.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  notification_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info'
    CHECK (severity IN ('info', 'success', 'warning', 'critical')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_tab TEXT,
  entity_type TEXT,
  entity_id TEXT,
  actor_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  dismissed_at TIMESTAMPTZ,
  dedupe_key TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_notifications_type_nonempty CHECK (btrim(notification_type) <> ''),
  CONSTRAINT chk_staff_notifications_title_nonempty CHECK (btrim(title) <> ''),
  CONSTRAINT chk_staff_notifications_message_nonempty CHECK (btrim(message) <> '')
);

-- Watermark index for GET /api/sync/delta?since=...
CREATE INDEX IF NOT EXISTS idx_staff_notifications_user_delta
  ON public.staff_notifications (user_id, updated_at DESC, created_at DESC);

-- Fast unread inbox & badge count lookup
CREATE INDEX IF NOT EXISTS idx_staff_notifications_user_unread
  ON public.staff_notifications (user_id, created_at DESC)
  WHERE is_read = FALSE AND is_dismissed = FALSE;

-- Idempotency guard against duplicate notification inserts on retries
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_notifications_user_dedupe
  ON public.staff_notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND btrim(dedupe_key) <> '';

-- -----------------------------------------------------------------------------
-- 8. Additive Alignment on public.users (Custom Auth Profile Self-Service)
--    Staff may update name, phone, email, and username (with password confirm,
--    case-insensitive uniqueness, session_version rotation & old session revoke).
--    Preserves any existing unique indexes untouched; creates partial unique
--    indexes (excluding soft-deleted users) only if absent.
-- -----------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS profile_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS username_changed_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'users'
      AND indexname IN ('uq_users_username_lower', 'uq_users_username_normalized')
  ) THEN
    CREATE UNIQUE INDEX uq_users_username_lower
      ON public.users (lower(btrim(username)))
      WHERE username IS NOT NULL
        AND btrim(username) <> ''
        AND COALESCE(is_deleted, FALSE) = FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'users'
      AND indexname = 'uq_users_email_normalized'
  ) THEN
    CREATE UNIQUE INDEX uq_users_email_normalized
      ON public.users (lower(btrim(email)))
      WHERE email IS NOT NULL
        AND btrim(email) <> ''
        AND COALESCE(is_deleted, FALSE) = FALSE;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 9. Additive Alignment on public.assignment_history (Superadmin Leave Override)
--    Non-destructive columns to record mandatory reason when Superadmin overrides
--    a 409 leave/schedule block during WO assign/reassign.
-- -----------------------------------------------------------------------------
ALTER TABLE public.assignment_history
  ADD COLUMN IF NOT EXISTS leave_override BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS leave_override_reason TEXT,
  ADD COLUMN IF NOT EXISTS leave_schedule_id TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_assignment_history_leave_override_reason'
      AND conrelid = 'public.assignment_history'::regclass
  ) THEN
    ALTER TABLE public.assignment_history
      ADD CONSTRAINT chk_assignment_history_leave_override_reason CHECK (
        leave_override = FALSE
        OR (leave_override_reason IS NOT NULL AND btrim(leave_override_reason) <> '')
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 10. Additive RBAC Permissions (Strictly Separate from 'manage_leader_schedule')
--     - 'manage_leader_schedule' remains exclusively for Overdue WO Reschedule.
--     - New permissions:
--         * request_staff_leave
--         * manage_staff_leave
--         * approve_staff_leave
--         * manage_leave_policies
--     Appended non-destructively to public.roles and app_settings.role_permissions.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_add_map JSONB := '{
    "super_admin": ["request_staff_leave", "manage_staff_leave", "approve_staff_leave", "manage_leave_policies"],
    "leader":      ["request_staff_leave", "manage_staff_leave", "approve_staff_leave"],
    "dispatch":    ["request_staff_leave"],
    "installer":   ["request_staff_leave"]
  }'::jsonb;
  v_role_code TEXT;
  v_add_perms JSONB;
  v_setting_val JSONB;
  v_role_arr JSONB;
BEGIN
  -- 10a. Append to public.roles.permissions
  FOR v_role_code, v_add_perms IN
    SELECT key, value FROM jsonb_each(v_add_map)
  LOOP
    UPDATE public.roles r
    SET
      permissions = (
        SELECT COALESCE(jsonb_agg(DISTINCT p ORDER BY p), '[]'::jsonb)
        FROM (
          SELECT jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(r.permissions) = 'array' THEN r.permissions ELSE '[]'::jsonb END
          ) AS p
          UNION
          SELECT jsonb_array_elements_text(v_add_perms) AS p
        ) combined
      ),
      updated_at = now()
    WHERE r.code = v_role_code;
  END LOOP;

  -- 10b. Append to public.app_settings (setting_key = 'role_permissions') if present
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    SELECT setting_value INTO v_setting_val
    FROM public.app_settings
    WHERE setting_key = 'role_permissions'
    LIMIT 1;

    IF v_setting_val IS NOT NULL AND jsonb_typeof(v_setting_val) = 'object' THEN
      FOR v_role_code, v_add_perms IN
        SELECT key, value FROM jsonb_each(v_add_map)
      LOOP
        IF v_setting_val ? v_role_code THEN
          SELECT COALESCE(jsonb_agg(DISTINCT p ORDER BY p), '[]'::jsonb)
          INTO v_role_arr
          FROM (
            SELECT jsonb_array_elements_text(
              CASE WHEN jsonb_typeof(v_setting_val->v_role_code) = 'array'
                THEN v_setting_val->v_role_code
                ELSE '[]'::jsonb
              END
            ) AS p
            UNION
            SELECT jsonb_array_elements_text(v_add_perms) AS p
          ) combined_setting;

          v_setting_val := jsonb_set(v_setting_val, ARRAY[v_role_code], v_role_arr, TRUE);
        END IF;
      END LOOP;

      UPDATE public.app_settings
      SET
        setting_value = v_setting_val,
        updated_at = now()
      WHERE setting_key = 'role_permissions';
    END IF;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 11. Attach updated_at triggers (only if 0-arg public.morajaws_set_updated_at exists)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'morajaws_set_updated_at'
      AND p.pronargs = 0
      AND p.prorettype = 'trigger'::regtype
  ) THEN
    DROP TRIGGER IF EXISTS trg_staff_leave_role_policies_updated_at ON public.staff_leave_role_policies;
    CREATE TRIGGER trg_staff_leave_role_policies_updated_at
      BEFORE UPDATE ON public.staff_leave_role_policies
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();

    DROP TRIGGER IF EXISTS trg_staff_leave_quotas_updated_at ON public.staff_leave_quotas;
    CREATE TRIGGER trg_staff_leave_quotas_updated_at
      BEFORE UPDATE ON public.staff_leave_quotas
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();

    DROP TRIGGER IF EXISTS trg_staff_leave_schedule_rules_updated_at ON public.staff_leave_schedule_rules;
    CREATE TRIGGER trg_staff_leave_schedule_rules_updated_at
      BEFORE UPDATE ON public.staff_leave_schedule_rules
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();

    DROP TRIGGER IF EXISTS trg_staff_national_holidays_updated_at ON public.staff_national_holidays;
    CREATE TRIGGER trg_staff_national_holidays_updated_at
      BEFORE UPDATE ON public.staff_national_holidays
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();

    DROP TRIGGER IF EXISTS trg_staff_leave_requests_updated_at ON public.staff_leave_requests;
    CREATE TRIGGER trg_staff_leave_requests_updated_at
      BEFORE UPDATE ON public.staff_leave_requests
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();

    DROP TRIGGER IF EXISTS trg_staff_work_schedules_updated_at ON public.staff_work_schedules;
    CREATE TRIGGER trg_staff_work_schedules_updated_at
      BEFORE UPDATE ON public.staff_work_schedules
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();

    DROP TRIGGER IF EXISTS trg_staff_notifications_updated_at ON public.staff_notifications;
    CREATE TRIGGER trg_staff_notifications_updated_at
      BEFORE UPDATE ON public.staff_notifications
      FOR EACH ROW EXECUTE FUNCTION public.morajaws_set_updated_at();
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 12. Scope Helper & Transactional Atomic RPCs (service_role only)
--     Every mutating RPC receives p_actor_id and validates inside PostgreSQL:
--       1. Active non-deleted actor in public.users + role integrity
--       2. Policy lookup in public.staff_leave_role_policies
--       3. Approver scope ('global' vs fail-closed 'contractor_area') & target_roles
--       4. Self-approval forbidden unless policy.auto_approve_own_request = TRUE
--       5. Zero schedule date overlap via advisory lock + partial unique index
-- -----------------------------------------------------------------------------

-- 12a. Fail-closed contractor & area scope matcher (mirrors appFlowHelpers.ts)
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_a_cid TEXT := lower(regexp_replace(btrim(COALESCE(p_actor_contractor_id, '')), '\s+', ' ', 'g'));
  v_a_cname TEXT := lower(regexp_replace(btrim(COALESCE(p_actor_contractor, '')), '\s+', ' ', 'g'));
  v_a_area TEXT := lower(regexp_replace(btrim(COALESCE(p_actor_area, '')), '\s+', ' ', 'g'));
  v_t_cid TEXT := lower(regexp_replace(btrim(COALESCE(p_target_contractor_id, '')), '\s+', ' ', 'g'));
  v_t_cname TEXT := lower(regexp_replace(btrim(COALESCE(p_target_contractor, '')), '\s+', ' ', 'g'));
  v_t_area TEXT := lower(regexp_replace(btrim(COALESCE(p_target_area, '')), '\s+', ' ', 'g'));
  v_contractor_ok BOOLEAN := FALSE;
BEGIN
  IF (v_a_cid = '' AND v_a_cname = '') OR (v_t_cid = '' AND v_t_cname = '') THEN
    RETURN FALSE;
  END IF;

  IF v_a_cid <> '' AND v_t_cid <> '' AND v_a_cid = v_t_cid THEN
    v_contractor_ok := TRUE;
  ELSIF v_a_cname <> '' AND v_t_cname <> '' AND (
    v_a_cname = v_t_cname OR position(v_t_cname IN v_a_cname) > 0 OR position(v_a_cname IN v_t_cname) > 0
  ) THEN
    v_contractor_ok := TRUE;
  ELSIF v_a_cid <> '' AND v_t_cname <> '' AND (
    v_a_cid = v_t_cname OR position(v_t_cname IN v_a_cid) > 0 OR position(v_a_cid IN v_t_cname) > 0
  ) THEN
    v_contractor_ok := TRUE;
  ELSIF v_a_cname <> '' AND v_t_cid <> '' AND (
    v_a_cname = v_t_cid OR position(v_t_cid IN v_a_cname) > 0 OR position(v_a_cname IN v_t_cid) > 0
  ) THEN
    v_contractor_ok := TRUE;
  END IF;

  IF NOT v_contractor_ok THEN
    RETURN FALSE;
  END IF;

  IF v_a_area <> '' THEN
    IF v_t_area = '' THEN
      RETURN FALSE;
    END IF;
    IF NOT (
      v_t_area = v_a_area OR position(v_a_area IN v_t_area) > 0 OR position(v_t_area IN v_a_area) > 0
    ) THEN
      RETURN FALSE;
    END IF;
  END IF;

  RETURN TRUE;
END;
$$;

-- 12a-bis. Determine whether a specific WIB date deducts annual CUTI quota.
--          Rule:
--            - Only leave_type = 'CUTI' can ever deduct staff_leave_quotas
--              (enforced by CHECK constraints + RPCs; SAKIT/IZIN/LIBUR = 0).
--            - Active national holidays (deduct_annual_quota = FALSE) are NOT counted as CUTI days.
--            - Existing APPROVED auto-generated LIBUR off-days for (user_id, date) are NOT counted as CUTI days.
--            - Weekly off-days (both rotation_mode = 'fixed' and rotation_mode = 'rotating')
--              are NOT counted as CUTI days.
DROP FUNCTION IF EXISTS public.morajaws_is_cuti_day_deductible(TEXT, TEXT, TEXT, TEXT, TEXT, DATE);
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
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dow INTEGER := EXTRACT(DOW FROM p_date)::INTEGER; -- 0=Sun..6=Sat
  v_is_holiday BOOLEAN := FALSE;
  v_has_auto_off BOOLEAN := FALSE;
  v_rule public.staff_leave_schedule_rules%ROWTYPE;
  v_has_rule BOOLEAN := FALSE;
  v_pool_cid TEXT := lower(regexp_replace(btrim(COALESCE(NULLIF(btrim(COALESCE(p_contractor_id, '')), ''), NULLIF(btrim(COALESCE(p_contractor, '')), ''), 'no-contractor')), '\s+', ' ', 'g'));
  v_pool_area TEXT := lower(regexp_replace(btrim(COALESCE(NULLIF(btrim(COALESCE(p_area, '')), ''), 'no-area')), '\s+', ' ', 'g'));
  v_member_idx INTEGER := 0;
  v_pool_count INTEGER := 1;
  v_cycle INTEGER := 7;
  v_mod INTEGER := 7;
  v_day_idx INTEGER := 0;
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

  -- 2. Exclude already-published auto weekly off-days (source = 'auto', leave_type = 'LIBUR')
  IF NULLIF(btrim(COALESCE(p_user_id, '')), '') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.staff_work_schedules sws
      WHERE sws.user_id = p_user_id
        AND sws.schedule_date = p_date
        AND sws.status = 'APPROVED'
        AND sws.source = 'auto'
        AND sws.leave_type = 'LIBUR'
    ) INTO v_has_auto_off;

    IF v_has_auto_off THEN
      RETURN FALSE;
    END IF;
  END IF;

  -- 3. Exclude user's weekly off-day from the highest-specificity active rule (fixed or rotating)
  SELECT * INTO v_rule
  FROM public.staff_leave_schedule_rules r
  WHERE r.is_active = TRUE
    AND (
      (r.scope_type = 'contractor_area'
        AND public.morajaws_staff_scope_matches(r.contractor_id, r.contractor_name, r.area, p_contractor_id, p_contractor, p_area))
      OR (r.scope_type = 'contractor'
        AND public.morajaws_staff_scope_matches(r.contractor_id, r.contractor_name, NULL, p_contractor_id, p_contractor, p_area))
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
    ELSIF v_rule.rotation_mode = 'rotating' THEN
      WITH pool_members AS (
        SELECT
          u.id,
          (ROW_NUMBER() OVER (
            ORDER BY COALESCE(NULLIF(btrim(u.name), ''), u.username, u.id) ASC, u.id ASC
          ) - 1)::INTEGER AS idx
        FROM public.users u
        JOIN public.staff_leave_role_policies p
          ON p.role_code = u.role
         AND p.is_leave_enabled = TRUE
         AND p.can_be_scheduled = TRUE
        WHERE COALESCE(u.is_deleted, FALSE) = FALSE
          AND COALESCE(u.active, TRUE) = TRUE
          AND COALESCE(NULLIF(btrim(u.account_status), ''), 'active') = 'active'
          AND (u.locked_until IS NULL OR u.locked_until <= now())
          AND lower(regexp_replace(btrim(COALESCE(NULLIF(btrim(COALESCE(u.contractor_id, '')), ''), NULLIF(btrim(COALESCE(u.contractor, '')), ''), 'no-contractor')), '\s+', ' ', 'g')) = v_pool_cid
          AND lower(regexp_replace(btrim(COALESCE(NULLIF(btrim(COALESCE(u.area, '')), ''), 'no-area')), '\s+', ' ', 'g')) = v_pool_area
      )
      SELECT
        COALESCE((SELECT pm.idx FROM pool_members pm WHERE pm.id = p_user_id LIMIT 1), 0),
        GREATEST(1, (SELECT COUNT(*)::INTEGER FROM pool_members))
      INTO v_member_idx, v_pool_count;

      v_cycle := GREATEST(1, LEAST(7, COALESCE(v_rule.rotation_cycle_days, 7)));
      v_mod := GREATEST(v_pool_count, v_cycle);
      v_day_idx := (p_date - DATE '1970-01-01')::INTEGER;
      IF ((v_member_idx + v_day_idx) % v_mod) < v_rule.weekly_off_days THEN
        RETURN FALSE;
      END IF;
    END IF;
  END IF;

  RETURN TRUE;
END;
$$;

-- 12b. Approve an existing PENDING leave request and expand daily schedules atomically
DROP FUNCTION IF EXISTS public.morajaws_approve_staff_leave_tx(TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.morajaws_approve_staff_leave_tx(
  p_request_id TEXT,
  p_actor_id TEXT,
  p_actor_name TEXT DEFAULT NULL,
  p_actor_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_clean_actor_id TEXT := btrim(COALESCE(p_actor_id, ''));
  v_clean_actor_role TEXT := NULLIF(btrim(COALESCE(p_actor_role, '')), '');
  v_actor public.users%ROWTYPE;
  v_actor_name TEXT;
  v_actor_policy public.staff_leave_role_policies%ROWTYPE;
  v_req public.staff_leave_requests%ROWTYPE;
  v_target_user public.users%ROWTYPE;
  v_target_role TEXT;
  v_target_contractor_id TEXT;
  v_target_contractor TEXT;
  v_target_area TEXT;
  v_is_self_request BOOLEAN := FALSE;
  v_conflict RECORD;
  v_day DATE;
  v_sched_id TEXT;
  v_source TEXT;
  v_constraint TEXT;
  v_day_deducts BOOLEAN := FALSE;
  v_deductible_dates DATE[] := ARRAY[]::DATE[];
  v_total_deducted INTEGER := 0;
  v_year_rec RECORD;
  v_policy_default_quota INTEGER := 12;
  v_quota_row public.staff_leave_quotas%ROWTYPE;
  v_available_days INTEGER := 0;
  v_superseded_req_ids TEXT[];
BEGIN
  IF v_clean_actor_id = '' THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'INVALID_ACTOR',
      'message', 'actor_id wajib diisi.'
    );
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_clean_actor_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(NULLIF(btrim(account_status), ''), 'active') = 'active'
    AND (locked_until IS NULL OR locked_until <= v_now)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'ACTOR_NOT_FOUND_OR_INACTIVE',
      'message', 'Akun operator tidak ditemukan, nonaktif, atau sedang terkunci.'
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

  SELECT * INTO v_req
  FROM public.staff_leave_requests
  WHERE id = btrim(COALESCE(p_request_id, ''))
  FOR UPDATE NOWAIT;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'NOT_FOUND',
      'message', 'Pengajuan libur/izin/cuti tidak ditemukan.'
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

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'TARGET_USER_NOT_FOUND',
      'message', 'Akun staff target tidak ditemukan.'
    );
  END IF;

  IF COALESCE(v_target_user.is_deleted, FALSE) = TRUE THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'TARGET_USER_DELETED',
      'message', 'Akun staff target sudah dihapus (soft-deleted).'
    );
  END IF;

  IF COALESCE(v_target_user.active, TRUE) = FALSE
     OR COALESCE(NULLIF(btrim(v_target_user.account_status), ''), 'active') <> 'active'
     OR (v_target_user.locked_until IS NOT NULL AND v_target_user.locked_until > v_now) THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'TARGET_USER_INACTIVE_OR_LOCKED',
      'message', 'Pengajuan tidak dapat disetujui karena akun staff target nonaktif atau sedang terkunci.'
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

  PERFORM pg_advisory_xact_lock(hashtext('staff_leave:' || v_req.user_id));

  -- Manual/direct requests supersede source='auto' schedules, while manual APPROVED schedules reject 409.
  SELECT schedule_date, leave_type, request_id, source
  INTO v_conflict
  FROM public.staff_work_schedules
  WHERE user_id = v_req.user_id
    AND status = 'APPROVED'
    AND schedule_date BETWEEN v_req.start_date AND v_req.end_date
    AND (v_req.entry_source = 'auto' OR source <> 'auto')
  ORDER BY schedule_date ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'SCHEDULE_DATE_CONFLICT',
      'conflictDate', v_conflict.schedule_date,
      'conflictLeaveType', v_conflict.leave_type,
      'conflictRequestId', v_conflict.request_id,
      'conflictSource', v_conflict.source,
      'message', format(
        'Staff sudah memiliki jadwal %s yang disetujui pada tanggal %s.',
        v_conflict.leave_type,
        to_char(v_conflict.schedule_date, 'YYYY-MM-DD')
      )
    );
  END IF;

  -- Pre-compute deductible CUTI dates BEFORE superseding 'auto' rows or touching quotas.
  -- Only leave_type = 'CUTI' deducts staff_leave_quotas (SAKIT/IZIN/LIBUR = 0).
  IF v_req.leave_type = 'CUTI' THEN
    v_deductible_dates := ARRAY(
      SELECT d::date
      FROM generate_series(v_req.start_date, v_req.end_date, interval '1 day') AS d
      WHERE public.morajaws_is_cuti_day_deductible(
        v_req.user_id, v_target_role, v_target_contractor_id, v_target_contractor, v_target_area, d::date
      )
      ORDER BY d::date ASC
    );
    v_total_deducted := COALESCE(array_length(v_deductible_dates, 1), 0);

    IF v_total_deducted > 0 THEN
      SELECT COALESCE(annual_leave_quota_days, 12) INTO v_policy_default_quota
      FROM public.staff_leave_role_policies
      WHERE role_code = v_target_role
      LIMIT 1;
      v_policy_default_quota := COALESCE(v_policy_default_quota, 12);

      -- PASS 1: Validate quota sufficiency across ALL affected years with ZERO quota mutations.
      FOR v_year_rec IN
        SELECT
          EXTRACT(YEAR FROM d)::INTEGER AS q_year,
          COUNT(*)::INTEGER AS deduct_cnt
        FROM unnest(v_deductible_dates) AS d
        GROUP BY 1
        ORDER BY 1
      LOOP
        SELECT * INTO v_quota_row
        FROM public.staff_leave_quotas
        WHERE user_id = v_req.user_id AND quota_year = v_year_rec.q_year
        FOR UPDATE;

        IF FOUND THEN
          v_available_days := (v_quota_row.annual_quota_days + v_quota_row.carry_over_days + v_quota_row.adjustment_days) - v_quota_row.used_days;
        ELSE
          v_available_days := v_policy_default_quota;
        END IF;

        IF v_available_days < v_year_rec.deduct_cnt THEN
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
      END LOOP;

      -- PASS 2: All years validated; commit atomic deductions across every affected year.
      FOR v_year_rec IN
        SELECT
          EXTRACT(YEAR FROM d)::INTEGER AS q_year,
          COUNT(*)::INTEGER AS deduct_cnt
        FROM unnest(v_deductible_dates) AS d
        GROUP BY 1
        ORDER BY 1
      LOOP
        INSERT INTO public.staff_leave_quotas (
          id, user_id, quota_year, annual_quota_days, carry_over_days, adjustment_days, used_days, created_at, updated_at
        )
        VALUES (
          'slq_' || substr(md5(v_req.user_id || ':' || v_year_rec.q_year::text), 1, 18),
          v_req.user_id, v_year_rec.q_year, v_policy_default_quota, 0, 0, v_year_rec.deduct_cnt, v_now, v_now
        )
        ON CONFLICT (user_id, quota_year) DO UPDATE
        SET
          used_days = public.staff_leave_quotas.used_days + EXCLUDED.used_days,
          updated_at = v_now;
      END LOOP;
    END IF;
  END IF;

  -- Supersede any overlapping auto-generated weekly off-days ONLY AFTER quota validation passes.
  IF v_req.entry_source <> 'auto' THEN
    WITH superseded AS (
      UPDATE public.staff_work_schedules
      SET
        status = 'SUPERSEDED',
        deducts_quota = FALSE,
        superseded_by_request_id = v_req.id,
        updated_at = v_now
      WHERE user_id = v_req.user_id
        AND status = 'APPROVED'
        AND source = 'auto'
        AND schedule_date BETWEEN v_req.start_date AND v_req.end_date
      RETURNING request_id
    )
    SELECT ARRAY_AGG(DISTINCT request_id) INTO v_superseded_req_ids
    FROM superseded;

    IF COALESCE(array_length(v_superseded_req_ids, 1), 0) > 0 THEN
      UPDATE public.staff_leave_requests r
      SET
        status = 'CANCELLED',
        cancellation_reason = format('Digantikan oleh jadwal/pengajuan manual (%s).', v_req.id),
        cancelled_by_id = v_actor.id,
        cancelled_by_name = v_actor_name,
        cancelled_by_role = v_actor.role,
        cancelled_at = v_now,
        updated_at = v_now
      WHERE r.id = ANY(v_superseded_req_ids)
        AND r.entry_source = 'auto'
        AND r.status = 'APPROVED'
        AND NOT EXISTS (
          SELECT 1 FROM public.staff_work_schedules s
          WHERE s.request_id = r.id AND s.status = 'APPROVED'
        );
    END IF;
  END IF;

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

  v_source := CASE
    WHEN v_req.entry_source IN ('leader_schedule', 'admin_schedule', 'auto') THEN v_req.entry_source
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
      superseded_by_request_id = NULL,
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

-- 12c. Direct auto-APPROVED schedule entry by authorized Leader or Superadmin (and 'auto' generator)
DROP FUNCTION IF EXISTS public.morajaws_create_direct_staff_schedule_tx(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, TEXT, TEXT, JSONB);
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
SECURITY DEFINER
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
  v_constraint TEXT;
  v_day_deducts BOOLEAN := FALSE;
  v_deductible_dates DATE[] := ARRAY[]::DATE[];
  v_total_deducted INTEGER := 0;
  v_year_rec RECORD;
  v_policy_default_quota INTEGER := 12;
  v_quota_row public.staff_leave_quotas%ROWTYPE;
  v_available_days INTEGER := 0;
  v_eff_cid TEXT;
  v_eff_cname TEXT;
  v_eff_area TEXT;
  v_superseded_req_ids TEXT[];
BEGIN
  IF v_clean_target_id = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_TARGET_USER', 'message', 'Target staff wajib diisi.');
  END IF;
  IF v_clean_actor_id = '' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ACTOR', 'message', 'actor_id wajib diisi.');
  END IF;
  IF p_entry_source NOT IN ('leader_schedule', 'admin_schedule', 'auto') THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_ENTRY_SOURCE', 'message', 'Sumber jadwal langsung tidak valid.');
  END IF;
  IF p_leave_type NOT IN ('LIBUR', 'IZIN', 'CUTI', 'SAKIT') THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'INVALID_LEAVE_TYPE', 'message', 'Tipe jadwal/izin tidak valid.');
  END IF;
  IF p_entry_source = 'auto' AND p_leave_type <> 'LIBUR' THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'AUTO_GENERATE_LIBUR_ONLY', 'message', 'Penjadwalan otomatis hanya dapat menerbitkan tipe LIBUR.');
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

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_clean_actor_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(NULLIF(btrim(account_status), ''), 'active') = 'active'
    AND (locked_until IS NULL OR locked_until <= v_now)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'ACTOR_NOT_FOUND_OR_INACTIVE', 'message', 'Akun operator tidak ditemukan, nonaktif, atau sedang terkunci.');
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
    AND COALESCE(NULLIF(btrim(account_status), ''), 'active') = 'active'
    AND (locked_until IS NULL OR locked_until <= v_now)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'code', 'TARGET_USER_NOT_FOUND_OR_INACTIVE', 'message', 'Target staff tidak ditemukan, nonaktif, atau sedang terkunci.');
  END IF;

  v_target_name := COALESCE(NULLIF(btrim(v_target.name), ''), NULLIF(btrim(p_target_user_name), ''), v_target.username, v_target.id);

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

  PERFORM pg_advisory_xact_lock(hashtext('staff_leave:' || v_target.id));

  -- 'auto' generator NEVER overwrites ANY existing APPROVED schedule (manual or auto).
  -- Manual direct schedules ('leader_schedule', 'admin_schedule') supersede 'auto' rows,
  -- while manual APPROVED schedules reject 409 SCHEDULE_DATE_CONFLICT.
  SELECT schedule_date, leave_type, request_id, source
  INTO v_conflict
  FROM public.staff_work_schedules
  WHERE user_id = v_target.id
    AND status = 'APPROVED'
    AND schedule_date BETWEEN p_start_date AND p_end_date
    AND (p_entry_source = 'auto' OR source <> 'auto')
  ORDER BY schedule_date ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'SCHEDULE_DATE_CONFLICT',
      'conflictDate', v_conflict.schedule_date,
      'conflictLeaveType', v_conflict.leave_type,
      'conflictRequestId', v_conflict.request_id,
      'conflictSource', v_conflict.source,
      'message', format(
        'Staff sudah memiliki jadwal %s yang disetujui pada tanggal %s.',
        v_conflict.leave_type,
        to_char(v_conflict.schedule_date, 'YYYY-MM-DD')
      )
    );
  END IF;

  v_eff_cid := COALESCE(NULLIF(btrim(v_target.contractor_id), ''), NULLIF(btrim(COALESCE(p_contractor_id, '')), ''));
  v_eff_cname := COALESCE(NULLIF(btrim(v_target.contractor), ''), NULLIF(btrim(COALESCE(p_contractor, '')), ''));
  v_eff_area := COALESCE(NULLIF(btrim(v_target.area), ''), NULLIF(btrim(COALESCE(p_area, '')), ''));

  IF p_leave_type = 'CUTI' THEN
    v_deductible_dates := ARRAY(
      SELECT d::date
      FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
      WHERE public.morajaws_is_cuti_day_deductible(
        v_target.id, v_target.role, v_eff_cid, v_eff_cname, v_eff_area, d::date
      )
      ORDER BY d::date ASC
    );
    v_total_deducted := COALESCE(array_length(v_deductible_dates, 1), 0);

    IF v_total_deducted > 0 THEN
      v_policy_default_quota := COALESCE(v_target_policy.annual_leave_quota_days, 12);

      -- PASS 1: Validate quota across ALL affected years before mutating anything.
      FOR v_year_rec IN
        SELECT
          EXTRACT(YEAR FROM d)::INTEGER AS q_year,
          COUNT(*)::INTEGER AS deduct_cnt
        FROM unnest(v_deductible_dates) AS d
        GROUP BY 1
        ORDER BY 1
      LOOP
        SELECT * INTO v_quota_row
        FROM public.staff_leave_quotas
        WHERE user_id = v_target.id AND quota_year = v_year_rec.q_year
        FOR UPDATE;

        IF FOUND THEN
          v_available_days := (v_quota_row.annual_quota_days + v_quota_row.carry_over_days + v_quota_row.adjustment_days) - v_quota_row.used_days;
        ELSE
          v_available_days := v_policy_default_quota;
        END IF;

        IF v_available_days < v_year_rec.deduct_cnt THEN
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
      END LOOP;

      -- PASS 2: All years validated; apply quota deductions atomically.
      FOR v_year_rec IN
        SELECT
          EXTRACT(YEAR FROM d)::INTEGER AS q_year,
          COUNT(*)::INTEGER AS deduct_cnt
        FROM unnest(v_deductible_dates) AS d
        GROUP BY 1
        ORDER BY 1
      LOOP
        INSERT INTO public.staff_leave_quotas (
          id, user_id, quota_year, annual_quota_days, carry_over_days, adjustment_days, used_days, created_at, updated_at
        )
        VALUES (
          'slq_' || substr(md5(v_target.id || ':' || v_year_rec.q_year::text), 1, 18),
          v_target.id, v_year_rec.q_year, v_policy_default_quota, 0, 0, v_year_rec.deduct_cnt, v_now, v_now
        )
        ON CONFLICT (user_id, quota_year) DO UPDATE
        SET
          used_days = public.staff_leave_quotas.used_days + EXCLUDED.used_days,
          updated_at = v_now;
      END LOOP;
    END IF;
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

  -- Manual direct schedules supersede overlapping auto-generated weekly off-days after quota validation passes.
  IF p_entry_source <> 'auto' THEN
    WITH superseded AS (
      UPDATE public.staff_work_schedules
      SET
        status = 'SUPERSEDED',
        deducts_quota = FALSE,
        superseded_by_request_id = v_req.id,
        updated_at = v_now
      WHERE user_id = v_target.id
        AND status = 'APPROVED'
        AND source = 'auto'
        AND schedule_date BETWEEN p_start_date AND p_end_date
      RETURNING request_id
    )
    SELECT ARRAY_AGG(DISTINCT request_id) INTO v_superseded_req_ids
    FROM superseded;

    IF COALESCE(array_length(v_superseded_req_ids, 1), 0) > 0 THEN
      UPDATE public.staff_leave_requests r
      SET
        status = 'CANCELLED',
        cancellation_reason = format('Digantikan oleh jadwal langsung (%s).', v_req.id),
        cancelled_by_id = v_actor.id,
        cancelled_by_name = v_actor_name,
        cancelled_by_role = v_actor.role,
        cancelled_at = v_now,
        updated_at = v_now
      WHERE r.id = ANY(v_superseded_req_ids)
        AND r.entry_source = 'auto'
        AND r.status = 'APPROVED'
        AND NOT EXISTS (
          SELECT 1 FROM public.staff_work_schedules s
          WHERE s.request_id = r.id AND s.status = 'APPROVED'
        );
    END IF;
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
      v_sched_id, v_req.id, v_target.id, v_day, p_leave_type, v_day_deducts, 'APPROVED', p_entry_source,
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

-- 12d. Cancel a PENDING or APPROVED leave/schedule atomically with in-DB actor & scope validation
DROP FUNCTION IF EXISTS public.morajaws_cancel_staff_leave_tx(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.morajaws_cancel_staff_leave_tx(
  p_request_id TEXT,
  p_actor_id TEXT,
  p_actor_name TEXT DEFAULT NULL,
  p_actor_role TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_clean_actor_id TEXT := btrim(COALESCE(p_actor_id, ''));
  v_clean_actor_role TEXT := NULLIF(btrim(COALESCE(p_actor_role, '')), '');
  v_actor public.users%ROWTYPE;
  v_actor_name TEXT;
  v_actor_policy public.staff_leave_role_policies%ROWTYPE;
  v_req public.staff_leave_requests%ROWTYPE;
  v_target_user public.users%ROWTYPE;
  v_target_role TEXT;
  v_target_contractor_id TEXT;
  v_target_contractor TEXT;
  v_target_area TEXT;
  v_refund_rec RECORD;
  v_refunded_total INTEGER := 0;
BEGIN
  IF v_clean_actor_id = '' THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'INVALID_ACTOR',
      'message', 'actor_id wajib diisi.'
    );
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_clean_actor_id
    AND COALESCE(is_deleted, FALSE) = FALSE
    AND COALESCE(active, TRUE) = TRUE
    AND COALESCE(NULLIF(btrim(account_status), ''), 'active') = 'active'
    AND (locked_until IS NULL OR locked_until <= v_now)
  LIMIT 1;

  IF NOT FOUND THEN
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
      'message', format('Kebijakan jadwal/cuti untuk role %s tidak aktif.', v_actor.role)
    );
  END IF;

  SELECT * INTO v_req
  FROM public.staff_leave_requests
  WHERE id = btrim(COALESCE(p_request_id, ''))
  FOR UPDATE NOWAIT;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'NOT_FOUND',
      'message', 'Pengajuan / jadwal staff tidak ditemukan.'
    );
  END IF;

  IF v_req.status NOT IN ('PENDING', 'APPROVED') THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'INVALID_STATUS_TRANSITION',
      'message', format('Status saat ini (%s) tidak dapat dibatalkan.', v_req.status)
    );
  END IF;

  SELECT * INTO v_target_user
  FROM public.users
  WHERE id = v_req.user_id
  LIMIT 1;

  v_target_role := COALESCE(NULLIF(btrim(v_target_user.role), ''), v_req.user_role_snapshot);
  v_target_contractor_id := COALESCE(NULLIF(btrim(v_target_user.contractor_id), ''), v_req.contractor_id_snapshot);
  v_target_contractor := COALESCE(NULLIF(btrim(v_target_user.contractor), ''), v_req.contractor_snapshot);
  v_target_area := COALESCE(NULLIF(btrim(v_target_user.area), ''), v_req.area_snapshot);

  IF v_req.user_id = v_actor.id THEN
    IF v_req.status = 'PENDING' THEN
      IF NOT COALESCE(v_actor_policy.can_request_own_leave, FALSE)
         AND NOT COALESCE(v_actor_policy.auto_approve_own_request, FALSE) THEN
        RETURN jsonb_build_object(
          'success', FALSE,
          'code', 'CANCEL_NOT_AUTHORIZED',
          'message', 'Role Anda tidak diizinkan membatalkan pengajuan ini.'
        );
      END IF;
    ELSE
      -- APPROVED schedule self-cancellation requires auto_approve_own_request; otherwise approver must cancel
      IF NOT COALESCE(v_actor_policy.auto_approve_own_request, FALSE) THEN
        RETURN jsonb_build_object(
          'success', FALSE,
          'code', 'SELF_CANCEL_APPROVED_FORBIDDEN',
          'message', 'Jadwal yang sudah disetujui hanya dapat dibatalkan oleh approver berwenang.'
        );
      END IF;
    END IF;
  ELSE
    IF NOT COALESCE(v_actor_policy.can_approve_subordinates, FALSE)
       OR v_actor_policy.approver_scope NOT IN ('contractor_area', 'global') THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'APPROVER_NOT_AUTHORIZED',
        'message', format('Role %s tidak berwenang membatalkan jadwal staff lain.', v_actor.role)
      );
    END IF;

    IF NOT (v_actor_policy.target_roles ? v_target_role) THEN
      RETURN jsonb_build_object(
        'success', FALSE,
        'code', 'TARGET_ROLE_OUT_OF_POLICY',
        'message', format('Role %s tidak diizinkan membatalkan jadwal role %s.', v_actor.role, v_target_role)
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

  PERFORM pg_advisory_xact_lock(hashtext('staff_leave:' || v_req.user_id));

  -- Refund annual quota only for APPROVED CUTI days that actually deducted quota
  IF v_req.status = 'APPROVED' AND v_req.leave_type = 'CUTI' THEN
    FOR v_refund_rec IN
      SELECT
        EXTRACT(YEAR FROM schedule_date)::INTEGER AS q_year,
        COUNT(*)::INTEGER AS refund_cnt
      FROM public.staff_work_schedules
      WHERE request_id = v_req.id
        AND status = 'APPROVED'
        AND leave_type = 'CUTI'
        AND deducts_quota = TRUE
      GROUP BY 1
    LOOP
      IF COALESCE(v_refund_rec.refund_cnt, 0) > 0 THEN
        UPDATE public.staff_leave_quotas
        SET
          used_days = GREATEST(0, used_days - v_refund_rec.refund_cnt),
          updated_at = v_now
        WHERE user_id = v_req.user_id
          AND quota_year = v_refund_rec.q_year;
        v_refunded_total := v_refunded_total + v_refund_rec.refund_cnt;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.staff_leave_requests
  SET
    status = 'CANCELLED',
    quota_deducted_days = 0,
    cancelled_by_id = v_actor.id,
    cancelled_by_name = v_actor_name,
    cancelled_by_role = v_actor.role,
    cancelled_at = v_now,
    cancellation_reason = NULLIF(btrim(COALESCE(p_reason, '')), ''),
    updated_at = v_now
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  UPDATE public.staff_work_schedules
  SET
    status = 'CANCELLED',
    deducts_quota = FALSE,
    updated_at = v_now
  WHERE request_id = v_req.id
    AND status = 'APPROVED';

  RETURN jsonb_build_object(
    'success', TRUE,
    'request', to_jsonb(v_req),
    'quotaRefundedDays', v_refunded_total
  );
EXCEPTION
  WHEN lock_not_available THEN
    RETURN jsonb_build_object(
      'success', FALSE,
      'code', 'CONCURRENT_LEAVE_LOCKED',
      'message', 'Data jadwal sedang diproses oleh transaksi lain.'
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 13. Row Level Security (Deny-by-default for anon/authenticated; service_role only)
--     All access goes through Express Backend Proxy with Custom Auth validation.
-- -----------------------------------------------------------------------------
ALTER TABLE public.staff_leave_role_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_leave_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_leave_schedule_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_national_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_work_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.staff_leave_role_policies,
  public.staff_leave_quotas,
  public.staff_leave_schedule_rules,
  public.staff_national_holidays,
  public.staff_leave_requests,
  public.staff_work_schedules,
  public.staff_notifications
FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS p_staff_leave_role_policies_service_role_all ON public.staff_leave_role_policies;
CREATE POLICY p_staff_leave_role_policies_service_role_all
  ON public.staff_leave_role_policies
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS p_staff_leave_quotas_service_role_all ON public.staff_leave_quotas;
CREATE POLICY p_staff_leave_quotas_service_role_all
  ON public.staff_leave_quotas
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS p_staff_leave_schedule_rules_service_role_all ON public.staff_leave_schedule_rules;
CREATE POLICY p_staff_leave_schedule_rules_service_role_all
  ON public.staff_leave_schedule_rules
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS p_staff_national_holidays_service_role_all ON public.staff_national_holidays;
CREATE POLICY p_staff_national_holidays_service_role_all
  ON public.staff_national_holidays
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS p_staff_leave_requests_service_role_all ON public.staff_leave_requests;
CREATE POLICY p_staff_leave_requests_service_role_all
  ON public.staff_leave_requests
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS p_staff_work_schedules_service_role_all ON public.staff_work_schedules;
CREATE POLICY p_staff_work_schedules_service_role_all
  ON public.staff_work_schedules
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS p_staff_notifications_service_role_all ON public.staff_notifications;
CREATE POLICY p_staff_notifications_service_role_all
  ON public.staff_notifications
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT USAGE ON SCHEMA public TO service_role;
    GRANT ALL ON TABLE
      public.staff_leave_role_policies,
      public.staff_leave_quotas,
      public.staff_leave_schedule_rules,
      public.staff_national_holidays,
      public.staff_leave_requests,
      public.staff_work_schedules,
      public.staff_notifications
    TO service_role;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.morajaws_staff_scope_matches(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_is_cuti_day_deductible(TEXT, TEXT, TEXT, TEXT, TEXT, DATE)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_approve_staff_leave_tx(TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_create_direct_staff_schedule_tx(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.morajaws_cancel_staff_leave_tx(TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.morajaws_staff_scope_matches(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
    GRANT EXECUTE ON FUNCTION public.morajaws_is_cuti_day_deductible(TEXT, TEXT, TEXT, TEXT, TEXT, DATE) TO service_role;
    GRANT EXECUTE ON FUNCTION public.morajaws_approve_staff_leave_tx(TEXT, TEXT, TEXT, TEXT) TO service_role;
    GRANT EXECUTE ON FUNCTION public.morajaws_create_direct_staff_schedule_tx(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
    GRANT EXECUTE ON FUNCTION public.morajaws_cancel_staff_leave_tx(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 14. Documentation Comments & PostgREST Schema Cache Reload
-- -----------------------------------------------------------------------------
COMMENT ON TABLE public.staff_leave_role_policies IS
  'Dynamic per-role leave & schedule authorization matrix + annual quota default (Fase 1-2). Managed by super_admin without custom role creation forms.';
COMMENT ON TABLE public.staff_leave_quotas IS
  'Annual leave quota per staff per year (default 12 days/year, carry-over & adjustment managed by super_admin).';
COMMENT ON TABLE public.staff_leave_schedule_rules IS
  'Automatic scheduling rules managed by super_admin (weekly off days default 1, fixed/rotating mode, min active staff per contractor/area, max concurrent off).';
COMMENT ON TABLE public.staff_national_holidays IS
  'National, joint-leave, and company holidays (pure WIB DATE) managed by super_admin.';
COMMENT ON TABLE public.staff_leave_requests IS
  'Staff leave/izin/cuti/sakit requests and direct leader/super_admin schedules using pure DATE (Asia/Jakarta WIB).';
COMMENT ON TABLE public.staff_work_schedules IS
  'Canonical daily APPROVED schedule/leave ledger per user & WIB DATE; enforces zero overlap via partial unique index.';
COMMENT ON TABLE public.staff_notifications IS
  'Persistent in-app notifications synced via /api/sync/delta (updated_at watermark) and SSE.';

NOTIFY pgrst, 'reload schema';

COMMIT;
