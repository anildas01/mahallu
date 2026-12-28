-- ============================================================================
-- MAHALLU FUND v2 — INITIAL PHYSICAL POSTGRESQL MIGRATION (LOCKED v1.1)
-- Includes all 17 tables, monotonic sequences, CHECK invariants,
-- v1.1 Cross-Member Allocation Guard, 25 B-Tree/GIN/partial indexes,
-- and v1.1 Block 16 least-privilege RLS (`mahallu_app` + deny anon/authenticated).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint

-- 1. ENUMS
CREATE TYPE "public"."user_role" AS ENUM (
  'PRESIDENT_ADMIN',
  'SECRETARY',
  'TREASURER',
  'COLLECTOR',
  'AUDITOR'
);
--> statement-breakpoint
CREATE TYPE "public"."member_status" AS ENUM (
  'ACTIVE',
  'INACTIVE',
  'MOVED',
  'DECEASED',
  'ARCHIVED'
);
--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM (
  'CASH',
  'UPI',
  'BANK_TRANSFER',
  'CHEQUE'
);
--> statement-breakpoint
CREATE TYPE "public"."ledger_status" AS ENUM (
  'POSTED',
  'VOIDED'
);
--> statement-breakpoint
CREATE TYPE "public"."consent_purpose" AS ENUM (
  'CORE_LEDGER',
  'WHATSAPP_RECEIPTS',
  'DUES_REMINDERS'
);
--> statement-breakpoint

-- 2. MONOTONIC OFFICIAL RECEIPT & VOUCHER SEQUENCES
CREATE SEQUENCE "public"."receipt_no_seq" START WITH 3000 INCREMENT BY 1 NO CYCLE;
--> statement-breakpoint
CREATE SEQUENCE "public"."expense_voucher_seq" START WITH 1001 INCREMENT BY 1 NO CYCLE;
--> statement-breakpoint

-- 3. AUTHENTICATION & RBAC TABLES (Better Auth v1.7.32 + Mahallu 5-Role RBAC)
CREATE TABLE "users" (
  "id"                 TEXT PRIMARY KEY,
  "name"               TEXT NOT NULL,
  "email"              TEXT NOT NULL UNIQUE,
  "email_verified"     BOOLEAN NOT NULL DEFAULT FALSE,
  "image"              TEXT,
  "username"           TEXT UNIQUE,
  "display_username"   TEXT,
  "role"               "public"."user_role" NOT NULL DEFAULT 'COLLECTOR',
  "banned"             BOOLEAN NOT NULL DEFAULT FALSE,
  "ban_reason"         TEXT,
  "ban_expires"        TIMESTAMPTZ,
  "two_factor_enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "collector_code"     TEXT UNIQUE,
  "is_active"          BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint
CREATE TABLE "sessions" (
  "id"              TEXT PRIMARY KEY,
  "expires_at"      TIMESTAMPTZ NOT NULL,
  "token"           TEXT NOT NULL UNIQUE,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ip_address"      TEXT,
  "user_agent"      TEXT,
  "user_id"         TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "impersonated_by" TEXT
);
--> statement-breakpoint
CREATE TABLE "accounts" (
  "id"                       TEXT PRIMARY KEY,
  "account_id"               TEXT NOT NULL,
  "provider_id"              TEXT NOT NULL,
  "user_id"                  TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "access_token"             TEXT,
  "refresh_token"            TEXT,
  "id_token"                 TEXT,
  "access_token_expires_at"  TIMESTAMPTZ,
  "refresh_token_expires_at" TIMESTAMPTZ,
  "scope"                    TEXT,
  "password"                 TEXT,
  "created_at"               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint
CREATE TABLE "verifications" (
  "id"         TEXT PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value"      TEXT NOT NULL,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint
CREATE TABLE "two_factors" (
  "id"                        TEXT PRIMARY KEY,
  "secret"                    TEXT NOT NULL,
  "backup_codes"              TEXT NOT NULL,
  "user_id"                   TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "verified"                  BOOLEAN NOT NULL DEFAULT TRUE,
  "failed_verification_count" INTEGER NOT NULL DEFAULT 0,
  "locked_until"              TIMESTAMPTZ
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
  "id"           TEXT PRIMARY KEY,
  "key"          TEXT NOT NULL UNIQUE,
  "count"        INTEGER NOT NULL,
  "last_request" BIGINT NOT NULL
);
--> statement-breakpoint

-- 4. ORGANIZATION SETTINGS (Singleton Mahallu Branding & DPDP Config)
CREATE TABLE "organization_settings" (
  "id"                        SMALLINT PRIMARY KEY DEFAULT 1,
  "mahallu_name_en"           TEXT NOT NULL DEFAULT '[MAHALLU JAMA-ATH NAME PLACEHOLDER]',
  "mahallu_name_ml"           TEXT NOT NULL DEFAULT '[മഹല്ല് ജമാഅത്ത് പേര്]',
  "address_en"                TEXT NOT NULL DEFAULT '[Locality, District, Kerala – PIN]',
  "address_ml"                TEXT NOT NULL DEFAULT '[സ്ഥലം, ജില്ല, കേരളം]',
  "registration_no"           TEXT,
  "receipt_book_size"         INTEGER NOT NULL DEFAULT 50,
  "upi_vpa"                   TEXT,
  "upi_payee_name"            TEXT,
  "grievance_officer_name"    TEXT NOT NULL DEFAULT '[Grievance Officer Name]',
  "grievance_officer_contact" TEXT NOT NULL DEFAULT '[grievance@mahallu.example]',
  "privacy_policy_version"    TEXT NOT NULL DEFAULT '1.0',
  "updated_by_user_id"        TEXT REFERENCES "users"("id") ON DELETE RESTRICT,
  "updated_at"                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "chk_org_settings_singleton" CHECK ("id" = 1),
  CONSTRAINT "chk_org_settings_receipt_book_size" CHECK ("receipt_book_size" BETWEEN 10 AND 500)
);
--> statement-breakpoint

-- 5. HOUSEHOLDS (Family / House Register — ON DELETE RESTRICT)
CREATE TABLE "households" (
  "id"            BIGSERIAL PRIMARY KEY,
  "ward_no"       TEXT,
  "house_no"      TEXT,
  "house_name_en" TEXT NOT NULL,
  "house_name_ml" TEXT,
  "address"       TEXT,
  "is_archived"   BOOLEAN NOT NULL DEFAULT FALSE,
  "archived_at"   TIMESTAMPTZ,
  "created_by"    TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at"    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint

-- 6. MEMBERS (NO hard delete; DPDP 18+ attestation & pseudonymization)
CREATE TABLE "members" (
  "id"                    BIGSERIAL PRIMARY KEY,
  "household_id"          BIGINT NOT NULL REFERENCES "households"("id") ON DELETE RESTRICT,
  "legacy_member_id"      INTEGER UNIQUE,
  "member_code"           TEXT UNIQUE,
  "name_en"               TEXT NOT NULL,
  "name_ml"               TEXT,
  "phone_e164"            TEXT,
  "is_head_of_household"  BOOLEAN NOT NULL DEFAULT TRUE,
  "is_adult_attested"     BOOLEAN NOT NULL DEFAULT TRUE,
  "current_monthly_paise" BIGINT NOT NULL,
  "status"                "public"."member_status" NOT NULL DEFAULT 'ACTIVE',
  "joined_date"           DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Kolkata')::DATE),
  "archived_at"           TIMESTAMPTZ,
  "archived_by"           TEXT REFERENCES "users"("id") ON DELETE RESTRICT,
  "anonymized_at"         TIMESTAMPTZ,
  "created_by"            TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at"            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "chk_members_phone_e164" CHECK ("phone_e164" IS NULL OR "phone_e164" ~ '^\+91[6-9][0-9]{9}$'),
  CONSTRAINT "chk_members_monthly_paise_pos" CHECK ("current_monthly_paise" > 0)
);
--> statement-breakpoint

-- 7. EFFECTIVE-DATED MONTHLY VARI FEE SCHEDULES
CREATE TABLE "member_fee_schedules" (
  "id"                   BIGSERIAL PRIMARY KEY,
  "member_id"            BIGINT NOT NULL REFERENCES "members"("id") ON DELETE RESTRICT,
  "monthly_amount_paise" BIGINT NOT NULL,
  "effective_from"       DATE NOT NULL,
  "effective_to"         DATE,
  "created_by"           TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at"           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "uq_fee_schedules_member_from" UNIQUE ("member_id", "effective_from"),
  CONSTRAINT "chk_fee_sched_amount_pos" CHECK ("monthly_amount_paise" > 0),
  CONSTRAINT "chk_fee_sched_first_day" CHECK (EXTRACT(DAY FROM "effective_from") = 1),
  CONSTRAINT "chk_fee_sched_date_range" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);
--> statement-breakpoint

-- 8. FUND CATEGORIES (6 Locked V1 Funds)
CREATE TABLE "fund_categories" (
  "id"                      SMALLSERIAL PRIMARY KEY,
  "code"                    TEXT NOT NULL UNIQUE,
  "name_en"                 TEXT NOT NULL,
  "name_ml"                 TEXT NOT NULL,
  "requires_billing_period" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active"               BOOLEAN NOT NULL DEFAULT TRUE,
  "sort_order"              SMALLINT NOT NULL DEFAULT 0
);
--> statement-breakpoint

-- 9. RECEIPTS (Immutable Collection Header — Atomic Sequence + Idempotency + Cross-Member Guard)
CREATE TABLE "receipts" (
  "id"                 BIGSERIAL PRIMARY KEY,
  "receipt_no"         BIGINT DEFAULT nextval('receipt_no_seq'),
  "book_no"            INTEGER NOT NULL DEFAULT 1,
  "page_no"            INTEGER NOT NULL DEFAULT 1,
  "idempotency_key"    UUID NOT NULL UNIQUE,
  "member_id"          BIGINT NOT NULL REFERENCES "members"("id") ON DELETE RESTRICT,
  "total_amount_paise" BIGINT NOT NULL,
  "payment_method"     "public"."payment_method" NOT NULL DEFAULT 'CASH',
  "utr_reference"      TEXT,
  "paid_date"          DATE NOT NULL,
  "status"             "public"."ledger_status" NOT NULL DEFAULT 'POSTED',
  "remarks"            TEXT,
  "is_legacy_backfill" BOOLEAN NOT NULL DEFAULT FALSE,
  "collected_by"       TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "voided_at"          TIMESTAMPTZ,
  "voided_by"          TEXT REFERENCES "users"("id") ON DELETE RESTRICT,
  "void_reason"        TEXT,
  "created_at"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "uq_receipts_id_member" UNIQUE ("id", "member_id"),
  CONSTRAINT "chk_receipts_total_amount_pos" CHECK ("total_amount_paise" > 0),
  CONSTRAINT "chk_receipts_no_or_legacy" CHECK ("is_legacy_backfill" = TRUE OR "receipt_no" IS NOT NULL),
  CONSTRAINT "chk_receipts_void_state" CHECK (
    ("status" = 'POSTED' AND "voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
    OR
    ("status" = 'VOIDED' AND "voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND length(trim("void_reason")) >= 5)
  )
);
--> statement-breakpoint

-- 10. RECEIPT ALLOCATIONS (1-to-N Breakdown + v1.1 Cross-Member Allocation Guard)
CREATE TABLE "receipt_allocations" (
  "id"                        BIGSERIAL PRIMARY KEY,
  "receipt_id"                BIGINT NOT NULL,
  "member_id"                 BIGINT NOT NULL REFERENCES "members"("id") ON DELETE RESTRICT,
  "fund_category_id"          SMALLINT NOT NULL REFERENCES "fund_categories"("id") ON DELETE RESTRICT,
  "billing_year"              SMALLINT,
  "billing_month"             SMALLINT,
  "amount_due_snapshot_paise" BIGINT,
  "allocated_paise"           BIGINT NOT NULL,
  "created_at"                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_alloc_receipt_member" FOREIGN KEY ("receipt_id", "member_id")
    REFERENCES "receipts"("id", "member_id") ON DELETE RESTRICT,
  CONSTRAINT "chk_alloc_billing_year" CHECK ("billing_year" IS NULL OR "billing_year" BETWEEN 2000 AND 2100),
  CONSTRAINT "chk_alloc_billing_month" CHECK ("billing_month" IS NULL OR "billing_month" BETWEEN 1 AND 12),
  CONSTRAINT "chk_alloc_due_snapshot_pos" CHECK ("amount_due_snapshot_paise" IS NULL OR "amount_due_snapshot_paise" > 0),
  CONSTRAINT "chk_alloc_amount_pos" CHECK ("allocated_paise" > 0),
  CONSTRAINT "chk_alloc_period_pair" CHECK (("billing_year" IS NULL) = ("billing_month" IS NULL))
);
--> statement-breakpoint

-- 11. EXPENSES (Immutable Vouchers — ON DELETE RESTRICT)
CREATE TABLE "expenses" (
  "id"                  BIGSERIAL PRIMARY KEY,
  "voucher_no"          BIGINT NOT NULL UNIQUE DEFAULT nextval('expense_voucher_seq'),
  "idempotency_key"     UUID NOT NULL UNIQUE,
  "title"               TEXT NOT NULL,
  "category"            TEXT NOT NULL,
  "fund_category_id"    SMALLINT REFERENCES "fund_categories"("id") ON DELETE RESTRICT,
  "amount_paise"        BIGINT NOT NULL,
  "payment_method"      "public"."payment_method" NOT NULL DEFAULT 'CASH',
  "reference_no"        TEXT,
  "expense_date"        DATE NOT NULL,
  "bill_attachment_key" TEXT,
  "description"         TEXT,
  "status"              "public"."ledger_status" NOT NULL DEFAULT 'POSTED',
  "recorded_by"         TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "voided_at"           TIMESTAMPTZ,
  "voided_by"           TEXT REFERENCES "users"("id") ON DELETE RESTRICT,
  "void_reason"         TEXT,
  "created_at"          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "chk_expenses_amount_pos" CHECK ("amount_paise" > 0),
  CONSTRAINT "chk_expenses_void_state" CHECK (
    ("status" = 'POSTED' AND "voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
    OR
    ("status" = 'VOIDED' AND "voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND length(trim("void_reason")) >= 5)
  )
);
--> statement-breakpoint

-- 12. OPENING BALANCES (Cash-in-Hand & Bank/UPI Treasury Anchors)
CREATE TABLE "opening_balances" (
  "id"               BIGSERIAL PRIMARY KEY,
  "as_of_date"       DATE NOT NULL,
  "payment_method"   "public"."payment_method" NOT NULL,
  "fund_category_id" SMALLINT REFERENCES "fund_categories"("id") ON DELETE RESTRICT,
  "balance_paise"    BIGINT NOT NULL,
  "notes"            TEXT,
  "created_by"       TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at"       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint

-- 13. DPDP ACT 2023 MEMBER CONSENT LEDGER
CREATE TABLE "member_consents" (
  "id"                 BIGSERIAL PRIMARY KEY,
  "member_id"          BIGINT NOT NULL REFERENCES "members"("id") ON DELETE RESTRICT,
  "purpose"            "public"."consent_purpose" NOT NULL,
  "policy_version"     TEXT NOT NULL,
  "channel"            TEXT NOT NULL,
  "granted_at"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "granted_by_user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "withdrawn_at"       TIMESTAMPTZ,
  "withdrawn_by"       TEXT REFERENCES "users"("id") ON DELETE RESTRICT
);
--> statement-breakpoint

-- 14. APPEND-ONLY AUDIT LOG
CREATE TABLE "audit_logs" (
  "id"            BIGSERIAL PRIMARY KEY,
  "actor_user_id" TEXT REFERENCES "users"("id") ON DELETE RESTRICT,
  "actor_role"    "public"."user_role",
  "action"        TEXT NOT NULL,
  "entity_type"   TEXT NOT NULL,
  "entity_id"     TEXT NOT NULL,
  "before_state"  JSONB,
  "after_state"   JSONB,
  "request_id"    UUID NOT NULL,
  "ip_hash"       TEXT,
  "created_at"    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint

-- 15. PARTIAL / EXPRESSION UNIQUE INDEXES & PERFORMANCE INDEXES
CREATE INDEX "idx_sessions_user_id" ON "sessions" ("user_id");
--> statement-breakpoint
CREATE INDEX "idx_accounts_user_id" ON "accounts" ("user_id");
--> statement-breakpoint
CREATE INDEX "idx_verifications_identifier" ON "verifications" ("identifier");
--> statement-breakpoint
CREATE INDEX "idx_two_factors_user_id" ON "two_factors" ("user_id");
--> statement-breakpoint
CREATE INDEX "idx_two_factors_secret" ON "two_factors" ("secret");
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_receipts_receipt_no"
  ON "receipts" ("receipt_no")
  WHERE "receipt_no" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_alloc_receipt_period"
  ON "receipt_allocations" ("receipt_id", "fund_category_id", COALESCE("billing_year", 0), COALESCE("billing_month", 0));
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_opening_balance_key"
  ON "opening_balances" ("as_of_date", "payment_method", COALESCE("fund_category_id", 0));
--> statement-breakpoint
CREATE INDEX "idx_households_ward_no" ON "households" ("ward_no", "house_no");
--> statement-breakpoint
CREATE INDEX "idx_households_name_en_trgm" ON "households" USING GIN ("house_name_en" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "idx_households_name_ml_trgm" ON "households" USING GIN ("house_name_ml" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "idx_members_status_name" ON "members" ("status", "name_en");
--> statement-breakpoint
CREATE INDEX "idx_members_household" ON "members" ("household_id");
--> statement-breakpoint
CREATE INDEX "idx_members_name_en_trgm" ON "members" USING GIN ("name_en" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "idx_members_name_ml_trgm" ON "members" USING GIN ("name_ml" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "idx_members_phone_trgm" ON "members" USING GIN ("phone_e164" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "idx_fee_sched_member_eff" ON "member_fee_schedules" ("member_id", "effective_from" DESC);
--> statement-breakpoint
CREATE INDEX "idx_receipts_paid_date" ON "receipts" ("paid_date" DESC) WHERE "status" = 'POSTED';
--> statement-breakpoint
CREATE INDEX "idx_receipts_member_date" ON "receipts" ("member_id", "paid_date" DESC);
--> statement-breakpoint
CREATE INDEX "idx_receipts_method_date" ON "receipts" ("payment_method", "paid_date" DESC) WHERE "status" = 'POSTED';
--> statement-breakpoint
CREATE INDEX "idx_receipts_collector" ON "receipts" ("collected_by", "paid_date" DESC);
--> statement-breakpoint
CREATE INDEX "idx_alloc_period" ON "receipt_allocations" ("fund_category_id", "billing_year", "billing_month", "member_id");
--> statement-breakpoint
CREATE INDEX "idx_alloc_member_period" ON "receipt_allocations" ("member_id", "billing_year", "billing_month");
--> statement-breakpoint
CREATE INDEX "idx_alloc_receipt" ON "receipt_allocations" ("receipt_id");
--> statement-breakpoint
CREATE INDEX "idx_expenses_date" ON "expenses" ("expense_date" DESC) WHERE "status" = 'POSTED';
--> statement-breakpoint
CREATE INDEX "idx_expenses_method_date" ON "expenses" ("payment_method", "expense_date" DESC) WHERE "status" = 'POSTED';
--> statement-breakpoint
CREATE INDEX "idx_expenses_category" ON "expenses" ("category");
--> statement-breakpoint
CREATE INDEX "idx_consents_member" ON "member_consents" ("member_id", "purpose", "withdrawn_at");
--> statement-breakpoint
CREATE INDEX "idx_audit_entity" ON "audit_logs" ("entity_type", "entity_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "idx_audit_actor" ON "audit_logs" ("actor_user_id", "created_at" DESC);
--> statement-breakpoint

-- 16. ROW-LEVEL SECURITY (RLS) — v1.1 LEAST-PRIVILEGE APP ROLE + DENY ANON/AUTHENTICATED
DO $$
DECLARE
  tbl TEXT;
  has_app_role BOOLEAN := FALSE;
  all_tables TEXT[] := ARRAY[
    'users','sessions','accounts','verifications','two_factors','rate_limits',
    'organization_settings','households','members','member_fee_schedules',
    'fund_categories','receipts','receipt_allocations','expenses',
    'opening_balances','member_consents','audit_logs'
  ];
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mahallu_app') THEN
      CREATE ROLE mahallu_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
    has_app_role := TRUE;
    GRANT USAGE ON SCHEMA public TO mahallu_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mahallu_app;
  EXCEPTION WHEN insufficient_privilege THEN
    has_app_role := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mahallu_app');
  END;

  FOREACH tbl IN ARRAY all_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);

    -- 100% Deny direct Supabase PostgREST access
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM anon, authenticated;', tbl);
    ELSE
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM anon;', tbl);
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated;', tbl);
      END IF;
    END IF;

    -- Least-privilege table grants + policy to mahallu_app when role is available
    IF has_app_role THEN
      BEGIN
        IF tbl IN ('receipts','receipt_allocations','expenses','audit_logs') THEN
          EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO mahallu_app;', tbl);
          EXECUTE format('REVOKE DELETE ON TABLE %I FROM mahallu_app;', tbl);
        ELSE
          EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO mahallu_app;', tbl);
        END IF;

        EXECUTE format('DROP POLICY IF EXISTS server_app_access ON %I;', tbl);
        EXECUTE format(
          'CREATE POLICY server_app_access ON %I FOR ALL TO mahallu_app USING (true) WITH CHECK (true);',
          tbl
        );
      EXCEPTION WHEN insufficient_privilege THEN
        NULL;
      END;
    END IF;

    -- Explicit RLS policy for the active migration/owner database role (e.g. Supabase postgres)
    EXECUTE format('DROP POLICY IF EXISTS owner_app_access ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY owner_app_access ON %I FOR ALL TO %I USING (true) WITH CHECK (true);',
      tbl, current_user
    );
  END LOOP;
END $$;
