-- ==============================================================================
-- MORAJAWS MIGRATION 026 — ROLLBACK SCRIPT
-- File: migrations/026_rollback.sql
--
-- WARNING / GOVERNANCE:
--   - DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL & PRODUCTION BACKUP.
--   - Drops functions, triggers, policies, and the 7 new tables created by
--     Migration 026, plus additive columns added solely by Migration 026.
--   - PRESERVES pre-existing core tables & auth columns:
--       * public.users.session_version (created by Migrations 006 / 008)
--       * public.users unique indexes (uq_users_username_lower,
--         uq_users_username_normalized, uq_users_email_normalized)
--       * public.roles.permissions pre-existing entries (including
--         'manage_leader_schedule')
--       * public.work_orders, public.staff_attendance, public.staff_presence,
--         and existing public.assignment_history rows.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Drop Migration 026 RPC Functions & Scope Helper
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.morajaws_cancel_staff_leave_tx(TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.morajaws_create_direct_staff_schedule_tx(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.morajaws_approve_staff_leave_tx(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.morajaws_is_cuti_day_deductible(TEXT, TEXT, TEXT, TEXT, TEXT, DATE);
DROP FUNCTION IF EXISTS public.morajaws_staff_scope_matches(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

-- ------------------------------------------------------------------------------
-- 2. Drop Migration 026 Tables (Reverse Dependency Order)
--    Automatically removes associated indexes, RLS policies, and triggers.
-- ------------------------------------------------------------------------------
DROP TABLE IF EXISTS public.staff_notifications;
DROP TABLE IF EXISTS public.staff_work_schedules;
DROP TABLE IF EXISTS public.staff_leave_requests;
DROP TABLE IF EXISTS public.staff_national_holidays;
DROP TABLE IF EXISTS public.staff_leave_schedule_rules;
DROP TABLE IF EXISTS public.staff_leave_quotas;
DROP TABLE IF EXISTS public.staff_leave_role_policies;

-- ------------------------------------------------------------------------------
-- 3. Remove Additive Columns Added Solely by Migration 026
-- ------------------------------------------------------------------------------
ALTER TABLE public.assignment_history
  DROP CONSTRAINT IF EXISTS chk_assignment_history_leave_override_reason;

ALTER TABLE public.assignment_history
  DROP COLUMN IF EXISTS leave_schedule_id,
  DROP COLUMN IF EXISTS leave_override_reason,
  DROP COLUMN IF EXISTS leave_override;

-- Note: public.users.session_version and pre-existing user unique indexes
-- belong to earlier auth migrations (001/006/008) and are intentionally preserved.
ALTER TABLE public.users
  DROP COLUMN IF EXISTS username_changed_at,
  DROP COLUMN IF EXISTS profile_updated_at;

-- ------------------------------------------------------------------------------
-- 4. Remove ONLY the 4 Additive Leave Permissions Introduced by Migration 026
--    Leaves 'manage_leader_schedule' and all other existing permissions intact.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_remove_perms TEXT[] := ARRAY[
    'request_staff_leave',
    'manage_staff_leave',
    'approve_staff_leave',
    'manage_leave_policies'
  ];
  v_setting_val JSONB;
  v_role_code TEXT;
  v_filtered_arr JSONB;
BEGIN
  UPDATE public.roles r
  SET
    permissions = COALESCE((
      SELECT jsonb_agg(p)
      FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(r.permissions) = 'array' THEN r.permissions ELSE '[]'::jsonb END
      ) AS p
      WHERE NOT (p = ANY (v_remove_perms))
    ), '[]'::jsonb),
    updated_at = now()
  WHERE jsonb_typeof(r.permissions) = 'array'
    AND r.permissions ?| v_remove_perms;

  IF to_regclass('public.app_settings') IS NOT NULL THEN
    SELECT setting_value INTO v_setting_val
    FROM public.app_settings
    WHERE setting_key = 'role_permissions'
    LIMIT 1;

    IF v_setting_val IS NOT NULL AND jsonb_typeof(v_setting_val) = 'object' THEN
      FOR v_role_code IN
        SELECT key FROM jsonb_object_keys(v_setting_val) AS key
      LOOP
        IF jsonb_typeof(v_setting_val->v_role_code) = 'array' THEN
          SELECT COALESCE(jsonb_agg(p), '[]'::jsonb)
          INTO v_filtered_arr
          FROM jsonb_array_elements_text(v_setting_val->v_role_code) AS p
          WHERE NOT (p = ANY (v_remove_perms));

          v_setting_val := jsonb_set(v_setting_val, ARRAY[v_role_code], v_filtered_arr, TRUE);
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

-- ------------------------------------------------------------------------------
-- 5. Remove Migration 026 Tracking Entry if Recorded & Reload PostgREST Schema
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.morajaws_schema_migrations') IS NOT NULL THEN
    DELETE FROM public.morajaws_schema_migrations
    WHERE filename = '026_staff_leave_and_schedule_system.sql';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
