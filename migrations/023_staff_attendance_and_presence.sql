-- =============================================================================
-- MORAJAWS MIGRATION 023: STAFF ATTENDANCE & STAFF MONITORING (PRESENCE)
-- Authoritative PostgreSQL Schema, Constraints, RLS Policies & Private Storage
--
-- Features:
--   1. public.staff_attendance : 1 verified daily check-in per staff (Asia/Jakarta WIB)
--   2. public.staff_presence   : lightweight Online / Offline activity presence
--   3. storage.buckets / objects RLS for private selfie bucket 'staff-attendance-selfies'
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. public.staff_attendance
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  attendance_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  gps_accuracy DOUBLE PRECISION NOT NULL,
  selfie_path TEXT NOT NULL,
  role_snapshot TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_staff_attendance_user_date UNIQUE (user_id, attendance_date),
  CONSTRAINT chk_staff_attendance_valid_coords CHECK (
    latitude >= -90 AND latitude <= 90
    AND longitude >= -180 AND longitude <= 180
    AND NOT (abs(latitude) < 0.000001 AND abs(longitude) < 0.000001)
  ),
  CONSTRAINT chk_staff_attendance_valid_accuracy CHECK (
    gps_accuracy >= 0
  ),
  CONSTRAINT chk_staff_attendance_selfie_path CHECK (
    btrim(selfie_path) <> ''
  )
);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_date_check_in
  ON public.staff_attendance (attendance_date DESC, check_in_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_user_date
  ON public.staff_attendance (user_id, attendance_date DESC);

-- -----------------------------------------------------------------------------
-- 2. public.staff_presence
-- Decoupled from staff_attendance and installer GPS tracking.
-- Tracks last_active_at + explicit logout flag for Online / Offline monitoring.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_presence (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_explicitly_offline BOOLEAN NOT NULL DEFAULT FALSE,
  last_source TEXT DEFAULT 'heartbeat',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_presence_last_active
  ON public.staff_presence (last_active_at DESC);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'morajaws_set_updated_at'
  ) THEN
    DROP TRIGGER IF EXISTS trg_staff_presence_updated_at ON public.staff_presence;
    CREATE TRIGGER trg_staff_presence_updated_at
      BEFORE UPDATE ON public.staff_presence
      FOR EACH ROW
      EXECUTE FUNCTION public.morajaws_set_updated_at();
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Row Level Security (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.staff_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_presence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_attendance FROM anon;
REVOKE ALL ON public.staff_presence FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_attendance TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_presence TO service_role;
GRANT SELECT, INSERT ON public.staff_attendance TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.staff_presence TO authenticated;

-- Service role full access (Express authoritative backend)
DROP POLICY IF EXISTS staff_attendance_service_role_all ON public.staff_attendance;
CREATE POLICY staff_attendance_service_role_all
  ON public.staff_attendance
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS staff_presence_service_role_all ON public.staff_presence;
CREATE POLICY staff_presence_service_role_all
  ON public.staff_presence
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Authenticated staff can read their own attendance; Superadmin can read all
DROP POLICY IF EXISTS staff_attendance_select_own_or_superadmin ON public.staff_attendance;
CREATE POLICY staff_attendance_select_own_or_superadmin
  ON public.staff_attendance
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
        AND u.is_deleted = FALSE
        AND (
          u.role = 'super_admin'
          OR u.id = staff_attendance.user_id
        )
    )
  );

-- Authenticated active staff can insert ONLY their own attendance record
DROP POLICY IF EXISTS staff_attendance_insert_own ON public.staff_attendance;
CREATE POLICY staff_attendance_insert_own
  ON public.staff_attendance
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
        AND u.active = TRUE
        AND u.is_deleted = FALSE
        AND u.id = staff_attendance.user_id
    )
  );

-- Authenticated staff can view their own presence; Superadmin can view all
DROP POLICY IF EXISTS staff_presence_select_own_or_superadmin ON public.staff_presence;
CREATE POLICY staff_presence_select_own_or_superadmin
  ON public.staff_presence
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
        AND u.is_deleted = FALSE
        AND (
          u.role = 'super_admin'
          OR u.id = staff_presence.user_id
        )
    )
  );

DROP POLICY IF EXISTS staff_presence_upsert_own ON public.staff_presence;
CREATE POLICY staff_presence_upsert_own
  ON public.staff_presence
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
        AND u.active = TRUE
        AND u.is_deleted = FALSE
        AND u.id = staff_presence.user_id
    )
  );

DROP POLICY IF EXISTS staff_presence_update_own ON public.staff_presence;
CREATE POLICY staff_presence_update_own
  ON public.staff_presence
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
        AND u.active = TRUE
        AND u.is_deleted = FALSE
        AND u.id = staff_presence.user_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
        AND u.active = TRUE
        AND u.is_deleted = FALSE
        AND u.id = staff_presence.user_id
    )
  );

-- -----------------------------------------------------------------------------
-- 4. Private Supabase Storage Bucket & Policies ('staff-attendance-selfies')
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'staff-attendance-selfies',
      'staff-attendance-selfies',
      FALSE,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = FALSE,
          file_size_limit = 5242880,
          allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS attendance_selfie_insert_own ON storage.objects;
    CREATE POLICY attendance_selfie_insert_own
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'staff-attendance-selfies'
        AND EXISTS (
          SELECT 1
          FROM public.users u
          WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
            AND u.active = TRUE
            AND u.is_deleted = FALSE
            AND (storage.foldername(name))[1] = u.id
        )
      );

    DROP POLICY IF EXISTS attendance_selfie_select_own_or_superadmin ON storage.objects;
    CREATE POLICY attendance_selfie_select_own_or_superadmin
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'staff-attendance-selfies'
        AND EXISTS (
          SELECT 1
          FROM public.users u
          WHERE (u.auth_user_id = auth.uid() OR u.id = auth.uid()::text)
            AND u.is_deleted = FALSE
            AND (
              u.role = 'super_admin'
              OR (storage.foldername(name))[1] = u.id
            )
        )
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
