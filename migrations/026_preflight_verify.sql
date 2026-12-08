-- ==============================================================================
-- MORAJAWS MIGRATION 026 — PREFLIGHT VERIFICATION SQL (100% READ-ONLY)
-- Target: Production / Staging PostgreSQL (Supabase SQL Editor)
-- Execute FIRST — BEFORE reviewing or applying Migration 026.
--
-- Safety Guarantees:
--   - Zero DDL, zero DML, zero mutations, zero locks on production tables.
--   - Checks prerequisites for Custom Auth, Roles, Users, Contractors,
--     Assignment History, Triggers, and case-insensitive username/email uniqueness
--     (ignoring soft-deleted accounts when the unique index is partial or will
--      be created as partial by Migration 026).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- SECTION A: PREFLIGHT PASS / FAIL / WARNING SUMMARY CHECKLIST
-- ------------------------------------------------------------------------------
WITH idx_meta AS (
  SELECT
    EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'users'
        AND indexname IN ('uq_users_username_lower', 'uq_users_username_normalized')
    ) AS has_username_idx,
    EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'users'
        AND indexname IN ('uq_users_username_lower', 'uq_users_username_normalized')
        AND indexdef ~* 'is_deleted'
    ) AS has_partial_username_idx,
    EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'users'
        AND indexname = 'uq_users_email_normalized'
    ) AS has_email_idx,
    EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'users'
        AND indexname = 'uq_users_email_normalized'
        AND indexdef ~* 'is_deleted'
    ) AS has_partial_email_idx
),
username_dups AS (
  SELECT
    COUNT(*) FILTER (WHERE active_cnt > 1) AS active_dup_groups,
    COUNT(*) FILTER (WHERE total_cnt > 1) AS total_dup_groups
  FROM (
    SELECT
      lower(btrim(username)) AS norm_username,
      COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = FALSE) AS active_cnt,
      COUNT(*) AS total_cnt
    FROM public.users
    WHERE username IS NOT NULL AND btrim(username) <> ''
    GROUP BY 1
  ) t
),
email_dups AS (
  SELECT
    COUNT(*) FILTER (WHERE active_cnt > 1) AS active_dup_groups,
    COUNT(*) FILTER (WHERE total_cnt > 1) AS total_dup_groups
  FROM (
    SELECT
      lower(btrim(email)) AS norm_email,
      COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = FALSE) AS active_cnt,
      COUNT(*) AS total_cnt
    FROM public.users
    WHERE email IS NOT NULL AND btrim(email) <> ''
    GROUP BY 1
  ) t
),
checks AS (
  -- 1. Database environment context
  SELECT
    10 AS sort_order,
    'DB_CONTEXT' AS check_code,
    'PostgreSQL Database & Executing Role' AS check_name,
    'INFO' AS status,
    format('db=%s | user=%s | tz=%s', current_database(), current_user, current_setting('TIMEZONE')) AS observed_value,
    split_part(version(), ' on ', 1) AS details

  UNION ALL

  -- 2. Verify public.morajaws_set_updated_at() exists and returns TRIGGER
  SELECT
    20,
    'FN_UPDATED_AT',
    'public.morajaws_set_updated_at() Trigger Function',
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        JOIN pg_type t ON t.oid = p.prorettype
        WHERE n.nspname = 'public'
          AND p.proname = 'morajaws_set_updated_at'
          AND pg_get_function_identity_arguments(p.oid) = ''
          AND t.typname = 'trigger'
      ) THEN 'PASS'
      ELSE 'WARNING'
    END,
    COALESCE((
      SELECT format('exists | returns=%s | prosecdef=%s', t.typname, p.prosecdef)
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      JOIN pg_type t ON t.oid = p.prorettype
      WHERE n.nspname = 'public'
        AND p.proname = 'morajaws_set_updated_at'
        AND pg_get_function_identity_arguments(p.oid) = ''
      LIMIT 1
    ), 'missing'),
    'Migration 026 attaches updated_at triggers using public.morajaws_set_updated_at() if present.'

  UNION ALL

  -- 3. Verify required core tables exist
  SELECT
    30,
    'CORE_TABLES',
    'Core Referenced Tables (roles, users, contractors, assignment_history, app_settings)',
    CASE
      WHEN to_regclass('public.roles') IS NOT NULL
       AND to_regclass('public.users') IS NOT NULL
       AND to_regclass('public.contractors') IS NOT NULL
       AND to_regclass('public.assignment_history') IS NOT NULL THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      'roles=%s | users=%s | contractors=%s | assignment_history=%s | app_settings=%s',
      CASE WHEN to_regclass('public.roles') IS NOT NULL THEN 'exists' ELSE 'missing' END,
      CASE WHEN to_regclass('public.users') IS NOT NULL THEN 'exists' ELSE 'missing' END,
      CASE WHEN to_regclass('public.contractors') IS NOT NULL THEN 'exists' ELSE 'missing' END,
      CASE WHEN to_regclass('public.assignment_history') IS NOT NULL THEN 'exists' ELSE 'missing' END,
      CASE WHEN to_regclass('public.app_settings') IS NOT NULL THEN 'exists' ELSE 'missing' END
    ),
    'roles, users, contractors, and assignment_history are required by Migration 026.'

  UNION ALL

  -- 4. Verify public.users required columns & TEXT compatibility
  SELECT
    40,
    'USERS_SCHEMA',
    'public.users Columns & TEXT Identity Compatibility',
    CASE
      WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='id' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='username' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='role' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='contractor_id' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='contractor' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='area' AND data_type='text')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='active' AND data_type='boolean')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='is_deleted' AND data_type='boolean')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='account_status' AND data_type='text')
      THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      'id=%s | role=%s | contractor_id=%s | contractor=%s | area=%s | active=%s | is_deleted=%s | account_status=%s',
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='id'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='role'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='contractor_id'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='contractor'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='area'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='active'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='is_deleted'), 'missing'),
      COALESCE((SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='account_status'), 'missing')
    ),
    'RPCs in Migration 026 look up actor and target users in public.users using TEXT IDs.'

  UNION ALL

  -- 5. Confirm Custom Auth independence from users.auth_user_id
  SELECT
    50,
    'USERS_NO_AUTH_UID',
    'Custom Auth Independence (No auth_user_id Dependency)',
    CASE
      WHEN NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'auth_user_id'
      ) THEN 'PASS'
      ELSE 'INFO'
    END,
    CASE
      WHEN EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'auth_user_id'
      ) THEN 'present (ignored by 026)'
      ELSE 'absent'
    END,
    'Migration 026 uses MoraJaws Custom Auth (public.users + session_version) only.'

  UNION ALL

  -- 6. Verify core roles exist in public.roles
  SELECT
    60,
    'ROLES_SEED_CHECK',
    'Core System Roles Present in public.roles',
    CASE
      WHEN (
        SELECT COUNT(*) FROM public.roles
        WHERE code IN ('super_admin', 'leader', 'dispatch', 'installer')
      ) = 4 THEN 'PASS'
      ELSE 'FAIL'
    END,
    format(
      'found=%s/4 (%s)',
      (SELECT COUNT(*) FROM public.roles WHERE code IN ('super_admin', 'leader', 'dispatch', 'installer')),
      COALESCE((SELECT STRING_AGG(code, ', ' ORDER BY code) FROM public.roles), 'none')
    ),
    'All 4 core role codes must exist before seeding staff_leave_role_policies.'

  UNION ALL

  -- 7. Case-insensitive duplicate username check
  --    Ignores soft-deleted accounts (is_deleted = TRUE) when existing index is partial
  --    or when no username index exists yet (026 creates a partial unique index).
  SELECT
    70,
    'USERS_DUP_USERNAME_CI',
    'Case-Insensitive Duplicate Username Check (public.users)',
    CASE
      WHEN (SELECT has_username_idx AND NOT has_partial_username_idx FROM idx_meta) THEN
        CASE WHEN (SELECT total_dup_groups FROM username_dups) = 0 THEN 'PASS' ELSE 'FAIL' END
      ELSE
        CASE WHEN (SELECT active_dup_groups FROM username_dups) = 0 THEN 'PASS' ELSE 'FAIL' END
    END,
    format(
      'active_dup_groups=%s | all_rows_dup_groups=%s | index_mode=%s',
      (SELECT active_dup_groups FROM username_dups),
      (SELECT total_dup_groups FROM username_dups),
      (
        SELECT CASE
          WHEN NOT has_username_idx THEN 'absent_will_create_partial'
          WHEN has_partial_username_idx THEN 'partial_excluding_soft_deleted'
          ELSE 'non_partial_existing'
        END
        FROM idx_meta
      )
    ),
    'Soft-deleted users are ignored when username unique index is partial or newly created as partial.'

  UNION ALL

  -- 8. Case-insensitive duplicate email check
  --    Ignores soft-deleted accounts (is_deleted = TRUE) when existing index is partial
  --    or when no email index exists yet (026 creates a partial unique index).
  SELECT
    80,
    'USERS_DUP_EMAIL_CI',
    'Case-Insensitive Duplicate Email Check (public.users)',
    CASE
      WHEN (SELECT has_email_idx AND NOT has_partial_email_idx FROM idx_meta) THEN
        CASE WHEN (SELECT total_dup_groups FROM email_dups) = 0 THEN 'PASS' ELSE 'FAIL' END
      ELSE
        CASE WHEN (SELECT active_dup_groups FROM email_dups) = 0 THEN 'PASS' ELSE 'FAIL' END
    END,
    format(
      'active_dup_groups=%s | all_rows_dup_groups=%s | index_mode=%s',
      (SELECT active_dup_groups FROM email_dups),
      (SELECT total_dup_groups FROM email_dups),
      (
        SELECT CASE
          WHEN NOT has_email_idx THEN 'absent_will_create_partial'
          WHEN has_partial_email_idx THEN 'partial_excluding_soft_deleted'
          ELSE 'non_partial_existing'
        END
        FROM idx_meta
      )
    ),
    'Blank/NULL emails are always excluded; soft-deleted users are ignored when index is partial.'

  UNION ALL

  -- 9. Pre-state of Migration 026 tables
  SELECT
    90,
    'MIGRATION_026_TABLES_STATE',
    'Migration 026 Seven New Tables Pre-State',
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
      ) = 0 THEN 'PASS'
      ELSE 'WARNING'
    END,
    format(
      '%s / 7 already exist (%s)',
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
      ),
      COALESCE((
        SELECT STRING_AGG(table_name, ', ' ORDER BY table_name)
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
      ), 'none')
    ),
    'Clean preflight expects 0/7 before first execution; Migration 026 is idempotent.'

  UNION ALL

  -- 10. Verify manage_leader_schedule permission preservation
  SELECT
    100,
    'PERM_PRESERVATION',
    'Existing manage_leader_schedule Permission Preservation',
    'INFO',
    format(
      'roles_with_manage_leader_schedule=%s',
      COALESCE((
        SELECT STRING_AGG(code, ', ' ORDER BY code)
        FROM public.roles
        WHERE permissions ? 'manage_leader_schedule'
      ), 'none')
    ),
    'Migration 026 leaves manage_leader_schedule untouched and appends separate staff leave permissions.'
)
SELECT sort_order, check_code, check_name, status, observed_value, details
FROM checks
ORDER BY sort_order;

-- ------------------------------------------------------------------------------
-- SECTION B: BASELINE PRODUCTION INTEGRITY SNAPSHOT (READ-ONLY)
-- Compare against 026_postmigration_verify.sql Section B to confirm zero
-- unintended row mutations on users, work_orders, and assignment_history.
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
-- SECTION C: CASE-INSENSITIVE DUPLICATE & INDEX DIAGNOSTICS ON public.users
-- ------------------------------------------------------------------------------
SELECT
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'users'
ORDER BY indexname;

-- Duplicate usernames (case-insensitive & trimmed; includes both active & soft-deleted count)
SELECT
  lower(btrim(username)) AS normalized_username,
  COUNT(*) AS total_rows,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = FALSE) AS active_non_deleted_rows,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = TRUE) AS soft_deleted_rows,
  STRING_AGG(format('%s(deleted=%s)', id, COALESCE(is_deleted, FALSE)), ', ' ORDER BY id) AS affected_user_ids
FROM public.users
WHERE username IS NOT NULL AND btrim(username) <> ''
GROUP BY 1
HAVING COUNT(*) > 1
ORDER BY active_non_deleted_rows DESC, total_rows DESC;

-- Duplicate emails (case-insensitive & trimmed; includes both active & soft-deleted count)
SELECT
  lower(btrim(email)) AS normalized_email,
  COUNT(*) AS total_rows,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = FALSE) AS active_non_deleted_rows,
  COUNT(*) FILTER (WHERE COALESCE(is_deleted, FALSE) = TRUE) AS soft_deleted_rows,
  STRING_AGG(format('%s(deleted=%s)', id, COALESCE(is_deleted, FALSE)), ', ' ORDER BY id) AS affected_user_ids
FROM public.users
WHERE email IS NOT NULL AND btrim(email) <> ''
GROUP BY 1
HAVING COUNT(*) > 1
ORDER BY active_non_deleted_rows DESC, total_rows DESC;

-- Snapshot of current public.roles & app_settings.role_permissions
SELECT id, code, name, permissions
FROM public.roles
ORDER BY code;

SELECT setting_key, setting_value, updated_at, updated_by
FROM public.app_settings
WHERE setting_key = 'role_permissions';
