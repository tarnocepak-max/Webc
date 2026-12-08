# MoraJaws PostgreSQL Migrations

This directory contains the database migration scripts for **MoraJaws - Telecom Work Order & Dispatch Management**.

## Available Migrations

### `001_core_morajaws_schema.sql`
Defines the core database schema required by the MoraJaws enterprise dispatch and field operations platform:

1. **`roles`**:
   - Role codes (`super_admin`, `management_data`, `dispatch`, `leader`, `installer`, `it_support`)
   - Granular RBAC permissions stored in JSONB
   - Automatic `updated_at` trigger
2. **`users`**:
   - Authentication fields (`password_hash`, `salt`)
   - Role foreign key constraints referencing `roles(code)`
   - Contractor affiliation (`contractor_id`, `contractor_name`)
   - Coverage area and cluster name
   - Super Admin soft deletion fields (`is_deleted`, `deleted_at`, `deleted_by`, `deletion_reason`)
   - Login tracking (`last_login_at`, `login_count`)
3. **`contractors` & `coverage_areas`**:
   - Partner telecom contractor companies (e.g., MJS, KCS, CFN)
   - Assigned coverage areas (JSONB) and team leaders
4. **`work_orders`**:
   - Core identification (`wo_number`, `id_customer`, `ticket_number`, `date`, `date_upload`)
   - Customer details (`customer_name`, `customer_phone`, `customer_phone_normalized`, `street_name`, `address`, `area`, `cluster_name`)
   - Appointment & scheduling (`appointment_date`, `slot_time`, `ticket_category`)
   - FTTH Telecom infrastructure (`olt_code`, `fdt_code`, `fat_code`, `fat_port`, `dropcore_length`, ONT & router brands, serial numbers, MAC addresses)
   - Contractor & Field Staff assignment (`contractor_id`, `leader_name`, `installer_name`, `installer_contact`, `date_assign_technician`)
   - Status & tracking (`status_wo_agent`, `status_wo_installer`, `status_whatsapp`, `distribution_status`)
   - Super Admin soft deletion & archival (`is_archived`, `archived_at`, `is_deleted`, `deleted_at`, `deleted_by`, `deletion_reason`)
   - Dynamic columns & unmapped headers support (`additional_fields` JSONB, `unmapped_headers` JSONB)
   - Import batch tracking (`import_batch_id`, `import_date`)
5. **`assignments`**:
   - Complete work order technician allocation and reassignment ledger
   - Records previous and new installer, leader, contractor, reason, timestamps, and performing role
6. **`audit_logs`**:
   - Immutable audit trail tracking user actions, entity transitions, states (`previous_state`, `new_state`), IP addresses, and timestamps
7. **`technical_reports`**:
   - Field technician installation/maintenance results, root cause categories, optical power (dBm), device serial numbers, and photos
8. **`user_sessions`**:
   - Stateful session management, timeout tracking, device classification, and token revocation

## Running Migrations

### Using `psql` (Direct PostgreSQL Connection)
```bash
psql -h <HOST> -p 5432 -U <USERNAME> -d <DATABASE_NAME> -f migrations/001_core_morajaws_schema.sql
```

### Using PostgreSQL Connection URL
```bash
psql "$DATABASE_URL" -f migrations/001_core_morajaws_schema.sql
```

### Using Docker PostgreSQL Container
```bash
docker exec -i <CONTAINER_ID_OR_NAME> psql -U postgres -d morajaws < migrations/001_core_morajaws_schema.sql
```

### Default Credentials Seeded
- **Super Admin**: Username `superadmin` / Initial Password `12345678`
- **Management Data**: Username `datamgmt` / Initial Password `12345678`
- **Dispatcher**: Username `dispatch` / Initial Password `12345678`
- **Leader MJS**: Username `leadermjs` / Initial Password `12345678`
- **Installer 1**: Username `installer1` / Initial Password `12345678`

---

### `026_staff_leave_and_schedule_system.sql` *(Phase 2 Draft — Pending Approval)*
Staff Leave, Off-Day Scheduling, Quotas, National Holidays, Profile Alignment & In-App Notifications:

1. **Verification & Rollback Companions** (run strictly in order when approved):
   - **`026_preflight_verify.sql`**: 100% read-only preflight checklist (Custom Auth/table compatibility, existing `public.users` indexes, case-insensitive duplicate `username`/`email` checks ignoring soft-deleted accounts when index is partial, and baseline integrity MD5 snapshot).
   - **`026_staff_leave_and_schedule_system.sql`**: Forward-only idempotent schema migration (NOT yet registered in `server/migrationRunner.ts` `FORWARD_MIGRATIONS`).
   - **`026_postmigration_verify.sql`**: 100% read-only post-migration verification (tables, RLS, constraints, indexes, triggers, RPC validation rules, grants, and baseline integrity comparison).
   - **`026_rollback.sql`**: Rollback script dropping Migration 026 functions, 7 new tables, additive columns (`assignment_history` leave override columns, `users.profile_updated_at`/`username_changed_at`), and the 4 additive leave permissions while preserving `users.session_version`, existing user unique indexes, and `manage_leader_schedule`.
2. **Tables Introduced**:
   - `staff_leave_role_policies` (role matrix + default `annual_leave_quota_days = 12`)
   - `staff_leave_quotas` (per-staff annual leave quota & adjustment ledger, default 12 days/year)
   - `staff_leave_schedule_rules` (automatic scheduling rules: `weekly_off_days` default 1, `rotation_mode` `'fixed'`/`'rotating'`, `min_active_staff`, `max_concurrent_off`, `respect_national_holidays`)
   - `staff_national_holidays` (national/joint/company holidays on pure WIB `DATE`, managed by `super_admin`)
   - `staff_leave_requests` (`LIBUR`/`IZIN`/`CUTI`/`SAKIT` requests & direct schedules)
   - `staff_work_schedules` (canonical daily `APPROVED` ledger with partial unique index preventing overlap)
   - `staff_notifications` (persistent in-app notification inbox synced via `/api/sync/delta` & SSE)
3. **In-DB Validated RPCs (`service_role` only)**:
   - `morajaws_staff_scope_matches(...)`: fail-closed contractor/area scope matcher.
   - `morajaws_approve_staff_leave_tx(p_request_id, p_actor_id, ...)`: validates active actor, `staff_leave_role_policies` scope, rejects self-approval unless `auto_approve_own_request`, and guards against schedule date conflicts.
   - `morajaws_create_direct_staff_schedule_tx(..., p_actor_id, ...)`: validates actor/target policies, scope, self-approval rule, and date conflicts.
   - `morajaws_cancel_staff_leave_tx(p_request_id, p_actor_id, ...)`: validates actor, self-cancel (`PENDING` only unless `auto_approve_own_request`), or approver scope for subordinate cancellation.

