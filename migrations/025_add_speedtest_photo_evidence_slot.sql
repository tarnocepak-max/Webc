-- ============================================================================
-- MORAJAWS MIGRATION 025: ADD 'speedtest' (AND 'fat_port') TO wo_photo_evidence
-- Safe, idempotent, backward-compatible migration:
-- - Expands public.wo_photo_evidence slot_key CHECK constraint to include
--   'fat_port' and 'speedtest'.
-- - Preserves all existing work_orders and wo_photo_evidence rows untouched.
--
-- Rollback instructions:
--   ALTER TABLE public.wo_photo_evidence
--     DROP CONSTRAINT IF EXISTS wo_photo_evidence_slot_key_check;
--   ALTER TABLE public.wo_photo_evidence
--     ADD CONSTRAINT wo_photo_evidence_slot_key_check CHECK (
--       slot_key IN (
--         'opm',
--         'barcode_sn',
--         'fat_pole',
--         'customer_install',
--         'customer_house',
--         'fat_attenuation'
--       )
--     );
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.wo_photo_evidence') IS NOT NULL THEN
    ALTER TABLE public.wo_photo_evidence
      DROP CONSTRAINT IF EXISTS wo_photo_evidence_slot_key_check;

    ALTER TABLE public.wo_photo_evidence
      ADD CONSTRAINT wo_photo_evidence_slot_key_check CHECK (
        slot_key IN (
          'opm',
          'barcode_sn',
          'fat_pole',
          'fat_port',
          'customer_install',
          'customer_house',
          'fat_attenuation',
          'speedtest'
        )
      );
  END IF;
END $$;
