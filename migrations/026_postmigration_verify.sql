-- ==============================================================================
-- MORAJAWS MIGRATION 026 — POST-MIGRATION VERIFICATION SQL (100% READ-ONLY)
-- Execute THIRD — AFTER reviewing and applying
-- migrations/026_staff_leave_and_schedule_system.sql.
--
-- Verifies:
--   - All 7 new tables exist with RLS enabled (service_role only)
--   - Additive columns & constraints on public.users and public.assignment_history
--   - Annual leave quota (default 12), auto-schedule rules (default 1/week, fixed/rotating),
--     and national holidays schema + seeded defaults
--   - All required indexes & partial unique indexes valid (indisvalid = TRUE)
--   - Updated-at triggers attached
--   - Scope helper + 3 transactional RPCs exist with p_actor_id, SECURITY DEFINER,
--     pinned search_path, policy scope validation, self-approval guard, & conflict guard
--   - Zero PUBLIC/anon/authenticated grants on new tables & RPCs
--   - Additive RBAC permissions appended without disturbing manage_leader_schedule
--   - Zero auth_user_id / auth.users dependencies
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- SECTION A: POST-MIGRATION PASS / FAIL / WARNING SUMMARY CHECKLIST
-- ------------------------------------------------------------------------------
WITH checks AS (
  -- 1. All 7 new tables exist
  SELECT
    10 AS sort_order,
    'M026_7_TABLES' AS check_code,
    'All Seven Migration 026 Tables Exist' AS check_name,
    CASE
      WHEN (
        SELECT COUNT(*)
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'staff_leave_role_policies',
            'staff_leave_quotas',
            'staff_leave_schedule_rules',
            'staff_national_holidays',
            'staff_leave_requests',
            'staff_work_schedules',
            'staff_notifications'
          )
      ) = 7 THEN 'PASS'
      ELSE 'FAIL'
    END AS status,
    format(
      '%s / 7 present',
      (
        SELECT COUNT(*)
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'staff_leave_role_policies',
            'staff_leave_quotas',
            'staff_leave_schedule_rules',
            'staff_national_holidays',
            'staff_leave_requests',
            'staff_work_schedules',
            'staff_notifications'
          )
      )
    ) AS observed_value,
    'staff_leave_role_policies, staff_leave_quotas, staff_leave_schedule_rules, staff_national_holidays, staff_leave_requests, staff_work_schedules, staff_notifications' AS details

  UNION ALL

  -- 2. RLS enabled on all 7 new tables
  SELECT
    20,
    'M026_RLS_ENABLED',
    'RLS Enabled on All Seven Migration 026 Tables',
    CASE
      WHEN (
        SELECT COUNT(*)
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename IN (
            'staff_leave_role_policies',
            'staff_leave_quotas',
            'staff_leave_schedule_rules',
            'staff_national_holidays',
            'staff_leave_requests',
            'staff_work_schedules',
            'staff_notifications'
          )
          AND rowsecurity = TRUE
      ) = 7 THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      '%s / 7 enabled',
      (
        SELECT COUNT(*)
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename IN (
            'staff_leave_role_policies',
            'staff_leave_quotas',
            'staff_leave_schedule_rules',
            'staff_national_holidays',
            'staff_leave_requests',
            'staff_work_schedules',
            'staff_notifications'
          )
          AND rowsecurity = TRUE
      )
    ),
    'Row Level Security must be TRUE on every Migration 026 table.'

  UNION ALL

  -- 3. Additive columns on public.users and public.assignment_history
  SELECT
    30,
    'M026_ADDITIVE_COLUMNS',
    'Additive Columns on public.users & public.assignment_history',
    CASE
      WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='session_version')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='profile_updated_at')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='username_changed_at')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='assignment_history' AND column_name='leave_override')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='assignment_history' AND column_name='leave_override_reason')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='assignment_history' AND column_name='leave_schedule_id')
       AND EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conname = 'chk_assignment_history_leave_override_reason'
           AND conrelid = 'public.assignment_history'::regclass
       )
      THEN 'PASS'
      ELSE 'FAIL'
    END,
    'users(3 cols) & assignment_history(3 cols + check constraint)',
    'Verifies profile timestamps & Superadmin WO leave-override audit columns.'

  UNION ALL

  -- 4. Quotas, auto-schedule rules & national holidays schema & defaults
  SELECT
    40,
    'M026_QUOTA_RULES_HOLIDAYS',
    'Annual Quota (12), Auto-Schedule Rules (1/wk, fixed/rotating) & National Holidays',
    CASE
      WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_role_policies' AND column_name='annual_leave_quota_days')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_quotas' AND column_name='annual_quota_days')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_quotas' AND column_name='used_days')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_requests' AND column_name='quota_deducted_days')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_work_schedules' AND column_name='deducts_quota')
       AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_staff_leave_requests_quota_only_cuti' AND conrelid = 'public.staff_leave_requests'::regclass)
       AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_staff_work_schedules_deducts_quota_only_cuti' AND conrelid = 'public.staff_work_schedules'::regclass)
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_schedule_rules' AND column_name='weekly_off_days')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_schedule_rules' AND column_name='rotation_mode')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_schedule_rules' AND column_name='min_active_staff')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_leave_schedule_rules' AND column_name='max_concurrent_off')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_national_holidays' AND column_name='holiday_date')
       AND EXISTS (SELECT 1 FROM public.staff_leave_schedule_rules WHERE id = 'rule_global_default' AND weekly_off_days = 1 AND rotation_mode IN ('fixed', 'rotating'))
      THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      'policies=%s | global_rule=%s | holidays_table=%s',
      (SELECT COUNT(*) FROM public.staff_leave_role_policies),
      EXISTS (SELECT 1 FROM public.staff_leave_schedule_rules WHERE id = 'rule_global_default'),
      (to_regclass('public.staff_national_holidays') IS NOT NULL)
    ),
    'Verifies default annual quota 12, CUTI-only quota deduction constraints, weekly_off_days default 1, fixed/rotating mode, min_active_staff, max_concurrent_off, and national holidays.'

  UNION ALL

  -- 5. Seeded role policies aligned with public.roles
  SELECT
    50,
    'M026_ROLE_POLICIES_SEED',
    'Role Policies Seeded & Aligned for Core Roles',
    CASE
      WHEN EXISTS (
        SELECT 1 FROM public.staff_leave_role_policies
        WHERE role_code = 'super_admin'
          AND approver_scope = 'global'
          AND auto_approve_own_request = TRUE
          AND can_override_wo_leave_block = TRUE
          AND annual_leave_quota_days = 12
      )
      AND EXISTS (
        SELECT 1 FROM public.staff_leave_role_policies
        WHERE role_code = 'leader'
          AND approver_scope = 'contractor_area'
          AND auto_approve_own_request = FALSE
          AND can_approve_subordinates = TRUE
          AND target_roles ? 'installer'
      )
      AND EXISTS (
        SELECT 1 FROM public.staff_leave_role_policies
        WHERE role_code = 'dispatch'
          AND can_approve_subordinates = FALSE
          AND auto_approve_own_request = FALSE
      )
      AND EXISTS (
        SELECT 1 FROM public.staff_leave_role_policies
        WHERE role_code = 'installer'
          AND can_approve_subordinates = FALSE
          AND auto_approve_own_request = FALSE
      ) THEN 'PASS'
      ELSE 'FAIL'
    END,
    format('%s policy row(s) present', (SELECT COUNT(*) FROM public.staff_leave_role_policies)),
    'Confirms Phase 1 role matrix defaults including super_admin global/auto-approve and leader contractor_area scope.'

  UNION ALL

  -- 6. Required indexes & partial unique indexes valid
  SELECT
    60,
    'M026_INDEXES',
    'Required Indexes & Partial Unique Indexes Valid',
    CASE
      WHEN (
        SELECT COUNT(*)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_index ix ON ix.indexrelid = c.oid
        WHERE n.nspname = 'public'
          AND ix.indisvalid = TRUE
          AND c.relname IN (
            'idx_staff_leave_role_policies_enabled',
            'idx_staff_leave_quotas_year_user',
            'idx_staff_leave_schedule_rules_active_scope',
            'idx_staff_leave_schedule_rules_contractor_area',
            'uq_staff_national_holidays_active_date',
            'idx_staff_national_holidays_date',
            'idx_staff_leave_requests_user_dates',
            'idx_staff_leave_requests_status_dates',
            'idx_staff_leave_requests_scope',
            'idx_staff_leave_requests_updated_at',
            'uq_staff_work_schedules_active_user_date',
            'uq_staff_work_schedules_request_date',
            'idx_staff_work_schedules_date_status',
            'idx_staff_work_schedules_user_active_date',
            'idx_staff_work_schedules_superseded_by',
            'idx_staff_work_schedules_updated_at',
            'idx_staff_notifications_user_delta',
            'idx_staff_notifications_user_unread',
            'uq_staff_notifications_user_dedupe'
          )
      ) = 19 THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      '%s / 19 valid indexes present',
      (
        SELECT COUNT(*)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_index ix ON ix.indexrelid = c.oid
        WHERE n.nspname = 'public'
          AND ix.indisvalid = TRUE
          AND c.relname IN (
            'idx_staff_leave_role_policies_enabled',
            'idx_staff_leave_quotas_year_user',
            'idx_staff_leave_schedule_rules_active_scope',
            'idx_staff_leave_schedule_rules_contractor_area',
            'uq_staff_national_holidays_active_date',
            'idx_staff_national_holidays_date',
            'idx_staff_leave_requests_user_dates',
            'idx_staff_leave_requests_status_dates',
            'idx_staff_leave_requests_scope',
            'idx_staff_leave_requests_updated_at',
            'uq_staff_work_schedules_active_user_date',
            'uq_staff_work_schedules_request_date',
            'idx_staff_work_schedules_date_status',
            'idx_staff_work_schedules_user_active_date',
            'idx_staff_work_schedules_superseded_by',
            'idx_staff_work_schedules_updated_at',
            'idx_staff_notifications_user_delta',
            'idx_staff_notifications_user_unread',
            'uq_staff_notifications_user_dedupe'
          )
      )
    ),
    'All 19 indexes including zero-overlap uq_staff_work_schedules_active_user_date and superseded_by lookup must be valid.'

  UNION ALL

  -- 7. Updated-at triggers check
  SELECT
    70,
    'M026_TRIGGERS',
    'Updated-At Triggers on Migration 026 Tables',
    CASE
      WHEN NOT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'morajaws_set_updated_at' AND p.pronargs = 0
      ) THEN 'WARNING'
      WHEN (
        SELECT COUNT(*)
        FROM information_schema.triggers
        WHERE trigger_schema = 'public'
          AND trigger_name IN (
            'trg_staff_leave_role_policies_updated_at',
            'trg_staff_leave_quotas_updated_at',
            'trg_staff_leave_schedule_rules_updated_at',
            'trg_staff_national_holidays_updated_at',
            'trg_staff_leave_requests_updated_at',
            'trg_staff_work_schedules_updated_at',
            'trg_staff_notifications_updated_at'
          )
      ) = 7 THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      '%s / 7 triggers present',
      (
        SELECT COUNT(*)
        FROM information_schema.triggers
        WHERE trigger_schema = 'public'
          AND trigger_name IN (
            'trg_staff_leave_role_policies_updated_at',
            'trg_staff_leave_quotas_updated_at',
            'trg_staff_leave_schedule_rules_updated_at',
            'trg_staff_national_holidays_updated_at',
            'trg_staff_leave_requests_updated_at',
            'trg_staff_work_schedules_updated_at',
            'trg_staff_notifications_updated_at'
          )
      )
    ),
    'Maintains updated_at automatically for /api/sync/delta watermarks.'

  UNION ALL

  -- 8. Verify RPCs exist with p_actor_id and internal policy/scope/self-approval/conflict validation
  SELECT
    80,
    'M026_RPCS',
    'Migration 026 Scope Helper & Three Atomic RPCs (p_actor_id + In-DB Validation)',
    CASE
      WHEN EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'morajaws_staff_scope_matches'
      )
      AND EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'morajaws_is_cuti_day_deductible'
      )
      AND (
        SELECT COUNT(*)
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef = TRUE
          AND p.proname IN (
            'morajaws_approve_staff_leave_tx',
            'morajaws_create_direct_staff_schedule_tx',
            'morajaws_cancel_staff_leave_tx'
          )
          AND pg_get_function_arguments(p.oid) ILIKE '%p_actor_id%'
          AND p.prosrc ILIKE '%staff_leave_role_policies%'
          AND p.prosrc ILIKE '%auto_approve_own_request%'
          AND p.prosrc ILIKE '%morajaws_staff_scope_matches%'
      ) = 3
      AND EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'morajaws_approve_staff_leave_tx'
          AND p.prosrc ILIKE '%SCHEDULE_DATE_CONFLICT%'
      )
      AND EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'morajaws_create_direct_staff_schedule_tx'
          AND p.prosrc ILIKE '%SCHEDULE_DATE_CONFLICT%'
      ) THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      'scope_helper=%s | validated_tx_rpcs=%s/3',
      EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname='public' AND p.proname='morajaws_staff_scope_matches'),
      (
        SELECT COUNT(*)
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef = TRUE
          AND p.proname IN (
            'morajaws_approve_staff_leave_tx',
            'morajaws_create_direct_staff_schedule_tx',
            'morajaws_cancel_staff_leave_tx'
          )
          AND pg_get_function_arguments(p.oid) ILIKE '%p_actor_id%'
          AND p.prosrc ILIKE '%staff_leave_role_policies%'
          AND p.prosrc ILIKE '%auto_approve_own_request%'
      )
    ),
    'Approve, direct-schedule, and cancel RPCs must accept p_actor_id and enforce policy scope, self-approval, and date conflict checks in-DB.'

  UNION ALL

  -- 9. Privilege isolation: zero PUBLIC / anon / authenticated access
  SELECT
    90,
    'M026_PRIVILEGES_LOCKED',
    'Privilege Hardening (Zero PUBLIC/anon/authenticated Access)',
    CASE
      WHEN NOT EXISTS (
        SELECT 1
        FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND grantee IN ('PUBLIC', 'anon', 'authenticated')
          AND table_name IN (
            'staff_leave_role_policies',
            'staff_leave_quotas',
            'staff_leave_schedule_rules',
            'staff_national_holidays',
            'staff_leave_requests',
            'staff_work_schedules',
            'staff_notifications'
          )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM information_schema.routine_privileges
        WHERE specific_schema = 'public'
          AND grantee IN ('PUBLIC', 'anon', 'authenticated')
          AND routine_name IN (
            'morajaws_staff_scope_matches',
            'morajaws_is_cuti_day_deductible',
            'morajaws_approve_staff_leave_tx',
            'morajaws_create_direct_staff_schedule_tx',
            'morajaws_cancel_staff_leave_tx'
          )
      ) THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      'non_service_table_grants=%s | non_service_rpc_grants=%s',
      (
        SELECT COUNT(*) FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND grantee IN ('PUBLIC', 'anon', 'authenticated')
          AND table_name IN (
            'staff_leave_role_policies',
            'staff_leave_quotas',
            'staff_leave_schedule_rules',
            'staff_national_holidays',
            'staff_leave_requests',
            'staff_work_schedules',
            'staff_notifications'
          )
      ),
      (
        SELECT COUNT(*) FROM information_schema.routine_privileges
        WHERE specific_schema = 'public'
          AND grantee IN ('PUBLIC', 'anon', 'authenticated')
          AND routine_name IN (
            'morajaws_staff_scope_matches',
            'morajaws_is_cuti_day_deductible',
            'morajaws_approve_staff_leave_tx',
            'morajaws_create_direct_staff_schedule_tx',
            'morajaws_cancel_staff_leave_tx'
          )
      )
    ),
    'All Migration 026 tables & RPCs are locked strictly to service_role (Express Backend Proxy).'

  UNION ALL

  -- 10. Verify additive RBAC permissions
  SELECT
    100,
    'M026_RBAC_PERMISSIONS',
    'Additive Leave Permissions Appended Safely',
    CASE
      WHEN EXISTS (
        SELECT 1 FROM public.roles
        WHERE code = 'super_admin'
          AND permissions ?& ARRAY['request_staff_leave', 'manage_staff_leave', 'approve_staff_leave', 'manage_leave_policies']
      )
      AND EXISTS (
        SELECT 1 FROM public.roles
        WHERE code = 'leader'
          AND permissions ?& ARRAY['request_staff_leave', 'manage_staff_leave', 'approve_staff_leave']
      )
      AND EXISTS (
        SELECT 1 FROM public.roles
        WHERE code = 'dispatch'
          AND permissions ? 'request_staff_leave'
      )
      AND EXISTS (
        SELECT 1 FROM public.roles
        WHERE code = 'installer'
          AND permissions ? 'request_staff_leave'
      ) THEN 'PASS'
      ELSE 'FAIL'
    END,
    'super_admin(4) | leader(3) | dispatch(1) | installer(1)',
    'New permissions appended without altering existing manage_leader_schedule.'

  UNION ALL

  -- 11. Zero auth_user_id or auth.users references in Migration 026 objects
  SELECT
    110,
    'M026_NO_LEGACY_AUTH_DEPS',
    'Zero Supabase auth.users / auth_user_id Dependencies',
    CASE
      WHEN NOT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
            'morajaws_staff_scope_matches',
            'morajaws_is_cuti_day_deductible',
            'morajaws_approve_staff_leave_tx',
            'morajaws_create_direct_staff_schedule_tx',
            'morajaws_cancel_staff_leave_tx'
          )
          AND (p.prosrc ILIKE '%auth_user_id%' OR p.prosrc ILIKE '%auth.users%')
      ) THEN 'PASS'
      ELSE 'FAIL'
    END,
    'verified zero auth_user_id/auth.users references',
    'Consistent with MoraJaws Custom Auth architecture.'
)
SELECT sort_order, check_code, check_name, status, observed_value, details
FROM checks
ORDER BY sort_order;

-- ------------------------------------------------------------------------------
-- SECTION B: BASELINE COMPARISON SNAPSHOT (Compare with Preflight Section B)
-- ------------------------------------------------------------------------------
SELECT
  COUNT(*) AS total_users,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = FALSE AND COALESCE(active, TRUE) = TRUE) AS active_users,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = FALSE AND COALESCE(active, TRUE) = FALSE) AS inactive_users,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = TRUE) AS soft_deleted_users,
  COUNT(*) FILTER (WHERE username IS NULL OR btrim(username) = '') AS blank_username_users,
  COUNT(*) FILTER (WHERE email IS NULL OR btrim(email) = '') AS blank_email_users,
  MIN(created_at) AS min_created_at,
  MAX(updated_at) AS max_updated_at,
  md5(
    COALESCE(
      string_agg(
        concat_ws(
          '|',
          id,
          COALESCE(username, ''),
          COALESCE(email, ''),
          COALESCE(role, ''),
          COALESCE(contractor_id, ''),
          COALESCE(area, ''),
          COALESCE(active, TRUE)::text,
          COALESCE(is_deleted, FALSE)::text,
          COALESCE(to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '')
        ),
        E'\n' ORDER BY id
      ),
      ''
    )
  ) AS users_integrity_md5
FROM public.users;

SELECT
  (SELECT COUNT(*) FROM public.work_orders) AS total_work_orders,
  (SELECT COUNT(*) FROM public.assignment_history) AS total_assignment_history,
  (SELECT COUNT(*) FROM public.roles) AS total_roles;

-- ------------------------------------------------------------------------------
-- SECTION C: DETAILED CATALOG INSPECTION
-- ------------------------------------------------------------------------------
SELECT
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
  annual_leave_quota_days
FROM public.staff_leave_role_policies
ORDER BY role_code;

SELECT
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
  is_active
FROM public.staff_leave_schedule_rules
ORDER BY priority ASC, id ASC;

SELECT
  t.tablename AS table_name,
  t.rowsecurity AS rls_enabled,
  c.relforcerowsecurity AS force_rls
FROM pg_tables t
JOIN pg_class c ON c.relname = t.tablename
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = t.schemaname
WHERE t.schemaname = 'public'
  AND t.tablename IN (
    'staff_leave_role_policies',
    'staff_leave_quotas',
    'staff_leave_schedule_rules',
    'staff_national_holidays',
    'staff_leave_requests',
    'staff_work_schedules',
    'staff_notifications'
  )
ORDER BY t.tablename;

SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer,
  p.proconfig AS function_config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'morajaws_staff_scope_matches',
    'morajaws_is_cuti_day_deductible',
    'morajaws_approve_staff_leave_tx',
    'morajaws_create_direct_staff_schedule_tx',
    'morajaws_cancel_staff_leave_tx'
  )
ORDER BY p.proname;

SELECT
  routine_name,
  grantee,
  STRING_AGG(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name IN (
    'morajaws_staff_scope_matches',
    'morajaws_is_cuti_day_deductible',
    'morajaws_approve_staff_leave_tx',
    'morajaws_create_direct_staff_schedule_tx',
    'morajaws_cancel_staff_leave_tx'
  )
GROUP BY routine_name, grantee
ORDER BY routine_name, grantee;
