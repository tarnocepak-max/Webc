-- MoraJaws migration 007: provision the requested primary Superadmin account.
-- Apply after migrations 001-006 using the Supabase SQL editor or migration runner.
-- Password is stored as a PBKDF2 hash; the application upgrades it to bcrypt after successful login.
BEGIN;

DO $$
DECLARE
  v_user_id text;
  v_email_exists boolean := false;
  v_password_hash text := 'pbkdf2:sha256:310000:f53df92fa13b39f33eee3aaf263b0382:ae3de0d03c3ee7377cce06f04cd5fddab5bc0b7101c4b1b335b7758d9e2e2dc3';
BEGIN
  -- Non-destructive guard: if the primary 'rays' or 'u-ray' account already exists,
  -- preserve its existing credentials, emails, role, and session_version untouched.
  SELECT id INTO v_user_id
  FROM public.users
  WHERE lower(btrim(coalesce(username, ''))) = 'rays'
     OR id = 'u-ray'
  ORDER BY CASE
    WHEN id = 'u-ray' THEN 1
    ELSE 2
  END
  LIMIT 1;

  IF v_user_id IS NOT NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE lower(btrim(coalesce(email, ''))) = 'rayhanafirzanx@gmail.com'
  ) INTO v_email_exists;

  IF NOT v_email_exists THEN
    INSERT INTO public.users (
      id, name, username, email, alt_email, role, active,
      must_change_password, permissions, is_deleted, password_hash, payload,
      created_at, updated_at
    ) VALUES (
      'u-ray', 'Ray (Super Admin)', 'rays', 'rayhanafirzanx@gmail.com',
      'rayjs666@gmail.com, superadmin@morajaws.net, tarnocepak@gmail.com',
      'super_admin', true, true, '[]'::jsonb, false, v_password_hash,
      jsonb_build_object('passwordHash', v_password_hash, 'sessionVersion', 2),
      now(), now()
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

COMMIT;
