-- ============================================================================
-- MAHALLU FUND v2 — MIGRATION 0001: PRESIDENT DIGITAL SIGNATURE
-- Additive migration on `organization_settings` (inherits existing RLS &
-- `mahallu_app` grants cleanly without requiring superuser privileges).
-- ============================================================================

ALTER TABLE "organization_settings"
  ADD COLUMN IF NOT EXISTS "president_signature_data_url" TEXT,
  ADD COLUMN IF NOT EXISTS "president_signatory_name" TEXT,
  ADD COLUMN IF NOT EXISTS "president_signatory_title" TEXT NOT NULL DEFAULT 'President',
  ADD COLUMN IF NOT EXISTS "president_signature_updated_at" TIMESTAMPTZ;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_org_settings_president_signature'
  ) THEN
    ALTER TABLE "organization_settings"
      ADD CONSTRAINT "chk_org_settings_president_signature"
      CHECK (
        "president_signature_data_url" IS NULL
        OR (
          length("president_signature_data_url") <= 420000
          AND "president_signature_data_url" ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
        )
      );
  END IF;
END $$;
--> statement-breakpoint

-- Grant UPDATE on receipt_no_seq to mahallu_app so idempotent Excel imports can
-- safely advance receipt_no_seq above MAX(imported receipt_no) under least privilege.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mahallu_app') THEN
    GRANT USAGE, SELECT, UPDATE ON SEQUENCE "public"."receipt_no_seq" TO mahallu_app;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;
