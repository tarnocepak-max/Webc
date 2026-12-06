-- =============================================================================
-- MORAJAWS MIGRATION 024: STAFF ATTENDANCE SCHEMA ALIGNMENT
-- Non-destructive additive alignment for public.staff_attendance based on
-- full-stack source code audit (server/staffAttendanceService.ts &
-- src/types/attendance.ts).
--
-- Scope:
--   ONLY modifies public.staff_attendance.
--   Does NOT modify Auth, Work Order, GPS workflow, or public.staff_presence.
--   Does NOT drop any existing data, tables, buckets, policies, or columns.
-- =============================================================================

BEGIN;

-- 1. Add missing selfie metadata & timestamp columns used by INSERT / SELECT
ALTER TABLE public.staff_attendance
  ADD COLUMN IF NOT EXISTS selfie_mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  ADD COLUMN IF NOT EXISTS selfie_size_bytes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Ensure defaults remain present even if columns were previously created manually
ALTER TABLE public.staff_attendance
  ALTER COLUMN selfie_mime_type SET DEFAULT 'image/jpeg',
  ALTER COLUMN selfie_size_bytes SET DEFAULT 0,
  ALTER COLUMN updated_at SET DEFAULT now();

-- 1b. If any of the 3 columns already existed as nullable, enforce NOT NULL ONLY
--     when zero NULL rows exist (never silently mutates existing production data)
DO $$
DECLARE
  v_col TEXT;
  v_is_nullable TEXT;
  v_null_count BIGINT;
BEGIN
  FOREACH v_col IN ARRAY ARRAY['selfie_mime_type', 'selfie_size_bytes', 'updated_at']
  LOOP
    SELECT c.is_nullable
    INTO v_is_nullable
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'staff_attendance'
      AND c.column_name = v_col;

    IF v_is_nullable = 'YES' THEN
      EXECUTE format(
        'SELECT COUNT(*) FROM public.staff_attendance WHERE %I IS NULL',
        v_col
      ) INTO v_null_count;

      IF v_null_count > 0 THEN
        RAISE EXCEPTION
          'Migration 024 aborted safely: column public.staff_attendance.% is nullable and contains % NULL row(s). Inspect and resolve NULL rows explicitly before applying SET NOT NULL.',
          v_col, v_null_count;
      END IF;

      EXECUTE format(
        'ALTER TABLE public.staff_attendance ALTER COLUMN %I SET NOT NULL',
        v_col
      );
    END IF;
  END LOOP;
END $$;

-- 2. Align gps_accuracy nullability with normalizeGpsAccuracy() -> number | null
--    (Browser geolocation or fallback flows may legitimately omit accuracy / pass NULL)
ALTER TABLE public.staff_attendance
  ALTER COLUMN gps_accuracy DROP NOT NULL;

-- 3. Add non-destructive validation constraints consistent with NOT NULL columns
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_staff_attendance_selfie_mime_type'
      AND conrelid = 'public.staff_attendance'::regclass
  ) THEN
    ALTER TABLE public.staff_attendance
      ADD CONSTRAINT chk_staff_attendance_selfie_mime_type
      CHECK (btrim(selfie_mime_type) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_staff_attendance_selfie_size_bytes'
      AND conrelid = 'public.staff_attendance'::regclass
  ) THEN
    ALTER TABLE public.staff_attendance
      ADD CONSTRAINT chk_staff_attendance_selfie_size_bytes
      CHECK (selfie_size_bytes >= 0);
  END IF;
END $$;

-- 4. Attach updated_at trigger ONLY if public.morajaws_set_updated_at() with
--    0-argument TRIGGER signature exists in schema public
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
    DROP TRIGGER IF EXISTS trg_staff_attendance_updated_at ON public.staff_attendance;
    CREATE TRIGGER trg_staff_attendance_updated_at
      BEFORE UPDATE ON public.staff_attendance
      FOR EACH ROW
      EXECUTE FUNCTION public.morajaws_set_updated_at();
  END IF;
END $$;

-- 5. Force PostgREST schema cache reload so new/altered columns are immediately visible
NOTIFY pgrst, 'reload schema';

COMMIT;
