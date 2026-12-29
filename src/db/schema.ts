import { relations, sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  smallint,
  smallserial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ============================================================================
// 1. LOCKED ENUMS & ROLE TYPES (Shared Contracts v1.1)
// ============================================================================

export const USER_ROLES = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "COLLECTOR",
  "AUDITOR",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const MEMBER_STATUSES = [
  "ACTIVE",
  "INACTIVE",
  "MOVED",
  "DECEASED",
  "ARCHIVED",
] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const PAYMENT_METHODS = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const LEDGER_STATUSES = ["POSTED", "VOIDED"] as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];

export const CONSENT_PURPOSES = [
  "CORE_LEDGER",
  "WHATSAPP_RECEIPTS",
  "DUES_REMINDERS",
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const userRoleEnum = pgEnum("user_role", USER_ROLES);
export const memberStatusEnum = pgEnum("member_status", MEMBER_STATUSES);
export const paymentMethodEnum = pgEnum("payment_method", PAYMENT_METHODS);
export const ledgerStatusEnum = pgEnum("ledger_status", LEDGER_STATUSES);
export const consentPurposeEnum = pgEnum("consent_purpose", CONSENT_PURPOSES);

// ============================================================================
// 2. MONOTONIC OFFICIAL RECEIPT & VOUCHER SEQUENCES
// ============================================================================

export const receiptNoSeq = pgSequence("receipt_no_seq", {
  startWith: 3000,
  increment: 1,
  cycle: false,
});

export const expenseVoucherSeq = pgSequence("expense_voucher_seq", {
  startWith: 1001,
  increment: 1,
  cycle: false,
});

// ============================================================================
// 3. AUTHENTICATION & RBAC TABLES (Better Auth v1.7.32 + Mahallu 5-Role RBAC)
// Plugins: username(), admin({ adminRoles: ["PRESIDENT_ADMIN"], defaultRole: "COLLECTOR" }),
//          twoFactor(), rateLimit(storage: "database"), nextCookies()
// ============================================================================

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  username: text("username").unique(),
  displayUsername: text("display_username"),
  role: userRoleEnum("role").notNull().default("COLLECTOR"),
  banned: boolean("banned").notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  collectorCode: text("collector_code").unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (t) => [index("idx_sessions_user_id").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_accounts_user_id").on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_verifications_identifier").on(t.identifier)],
);

export const twoFactors = pgTable(
  "two_factors",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count")
      .notNull()
      .default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [
    index("idx_two_factors_user_id").on(t.userId),
    index("idx_two_factors_secret").on(t.secret),
  ],
);

export const rateLimits = pgTable("rate_limits", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/**
 * Exact model-to-table mapping passed to `drizzleAdapter(db, { provider: "pg", schema: authSchema })`.
 */
export const authSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
  twoFactor: twoFactors,
  rateLimit: rateLimits,
};

/**
 * Drizzle relational definitions for Better Auth v1.7.32 single-query joins
 * (`findSession`, `findUserByEmail({ includeAccounts: true })`, etc.).
 */
export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  twoFactors: many(twoFactors),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}));

export const twoFactorsRelations = relations(twoFactors, ({ one }) => ({
  user: one(users, {
    fields: [twoFactors.userId],
    references: [users.id],
  }),
}));

// ============================================================================
// 4. ORGANIZATION SETTINGS (Singleton Mahallu Branding & DPDP Config)
// ============================================================================

export const organizationSettings = pgTable(
  "organization_settings",
  {
    id: smallint("id").primaryKey().default(1),
    mahalluNameEn: text("mahallu_name_en")
      .notNull()
      .default("[MAHALLU JAMA-ATH NAME PLACEHOLDER]"),
    mahalluNameMl: text("mahallu_name_ml")
      .notNull()
      .default("[മഹല്ല് ജമാഅത്ത് പേര്]"),
    addressEn: text("address_en")
      .notNull()
      .default("[Locality, District, Kerala – PIN]"),
    addressMl: text("address_ml")
      .notNull()
      .default("[സ്ഥലം, ജില്ല, കേരളം]"),
    registrationNo: text("registration_no"),
    receiptBookSize: integer("receipt_book_size").notNull().default(50),
    upiVpa: text("upi_vpa"),
    upiPayeeName: text("upi_payee_name"),
    grievanceOfficerName: text("grievance_officer_name")
      .notNull()
      .default("[Grievance Officer Name]"),
    grievanceOfficerContact: text("grievance_officer_contact")
      .notNull()
      .default("[grievance@mahallu.example]"),
    privacyPolicyVersion: text("privacy_policy_version")
      .notNull()
      .default("1.0"),
    presidentSignatureDataUrl: text("president_signature_data_url"),
    presidentSignatoryName: text("president_signatory_name"),
    presidentSignatoryTitle: text("president_signatory_title")
      .notNull()
      .default("President"),
    presidentSignatureUpdatedAt: timestamp("president_signature_updated_at", {
      withTimezone: true,
    }),
    updatedByUserId: text("updated_by_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("chk_org_settings_singleton", sql`${t.id} = 1`),
    check(
      "chk_org_settings_receipt_book_size",
      sql`${t.receiptBookSize} BETWEEN 10 AND 500`,
    ),
    check(
      "chk_org_settings_president_signature",
      sql`${t.presidentSignatureDataUrl} IS NULL OR (length(${t.presidentSignatureDataUrl}) <= 420000 AND ${t.presidentSignatureDataUrl} ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$')`,
    ),
  ],
);

// ============================================================================
// 5. HOUSEHOLDS (Family / House Register — ON DELETE RESTRICT)
// ============================================================================

export const households = pgTable(
  "households",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    wardNo: text("ward_no"),
    houseNo: text("house_no"),
    houseNameEn: text("house_name_en").notNull(),
    houseNameMl: text("house_name_ml"),
    address: text("address"),
    isArchived: boolean("is_archived").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_households_ward_no").on(t.wardNo, t.houseNo),
    index("idx_households_name_en_trgm").using(
      "gin",
      t.houseNameEn.op("gin_trgm_ops"),
    ),
    index("idx_households_name_ml_trgm").using(
      "gin",
      t.houseNameMl.op("gin_trgm_ops"),
    ),
  ],
);

// ============================================================================
// 6. MEMBERS (NO hard delete; DPDP 18+ attestation & pseudonymization)
// ============================================================================

export const members = pgTable(
  "members",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    householdId: bigint("household_id", { mode: "number" })
      .notNull()
      .references(() => households.id, { onDelete: "restrict" }),
    legacyMemberId: integer("legacy_member_id").unique(),
    memberCode: text("member_code").unique(),
    nameEn: text("name_en").notNull(),
    nameMl: text("name_ml"),
    phoneE164: text("phone_e164"),
    isHeadOfHousehold: boolean("is_head_of_household").notNull().default(true),
    isAdultAttested: boolean("is_adult_attested").notNull().default(true),
    currentMonthlyPaise: bigint("current_monthly_paise", {
      mode: "bigint",
    }).notNull(),
    status: memberStatusEnum("status").notNull().default("ACTIVE"),
    joinedDate: date("joined_date", { mode: "string" })
      .notNull()
      .default(sql`((NOW() AT TIME ZONE 'Asia/Kolkata')::DATE)`),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: text("archived_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "chk_members_phone_e164",
      sql`${t.phoneE164} IS NULL OR ${t.phoneE164} ~ '^\\+91[6-9][0-9]{9}$'`,
    ),
    check("chk_members_monthly_paise_pos", sql`${t.currentMonthlyPaise} > 0`),
    index("idx_members_status_name").on(t.status, t.nameEn),
    index("idx_members_household").on(t.householdId),
    index("idx_members_name_en_trgm").using(
      "gin",
      t.nameEn.op("gin_trgm_ops"),
    ),
    index("idx_members_name_ml_trgm").using(
      "gin",
      t.nameMl.op("gin_trgm_ops"),
    ),
    index("idx_members_phone_trgm").using(
      "gin",
      t.phoneE164.op("gin_trgm_ops"),
    ),
  ],
);

// ============================================================================
// 7. EFFECTIVE-DATED MONTHLY VARI FEE SCHEDULES
// ============================================================================

export const memberFeeSchedules = pgTable(
  "member_fee_schedules",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    monthlyAmountPaise: bigint("monthly_amount_paise", {
      mode: "bigint",
    }).notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("uq_fee_schedules_member_from").on(t.memberId, t.effectiveFrom),
    check("chk_fee_sched_amount_pos", sql`${t.monthlyAmountPaise} > 0`),
    check(
      "chk_fee_sched_first_day",
      sql`EXTRACT(DAY FROM ${t.effectiveFrom}) = 1`,
    ),
    check(
      "chk_fee_sched_date_range",
      sql`${t.effectiveTo} IS NULL OR ${t.effectiveTo} >= ${t.effectiveFrom}`,
    ),
    index("idx_fee_sched_member_eff").on(t.memberId, t.effectiveFrom.desc()),
  ],
);

// ============================================================================
// 8. FUND CATEGORIES (6 Locked V1 Funds)
// ============================================================================

export const fundCategories = pgTable("fund_categories", {
  id: smallserial("id").primaryKey(),
  code: text("code").notNull().unique(),
  nameEn: text("name_en").notNull(),
  nameMl: text("name_ml").notNull(),
  requiresBillingPeriod: boolean("requires_billing_period")
    .notNull()
    .default(false),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
});

// ============================================================================
// 9. RECEIPTS (Immutable Collection Header + v1.1 Cross-Member Guard)
// ============================================================================

export const receipts = pgTable(
  "receipts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    receiptNo: bigint("receipt_no", { mode: "number" }).default(
      sql`nextval('receipt_no_seq')`,
    ),
    bookNo: integer("book_no").notNull().default(1),
    pageNo: integer("page_no").notNull().default(1),
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    totalAmountPaise: bigint("total_amount_paise", {
      mode: "bigint",
    }).notNull(),
    paymentMethod: paymentMethodEnum("payment_method")
      .notNull()
      .default("CASH"),
    utrReference: text("utr_reference"),
    paidDate: date("paid_date", { mode: "string" }).notNull(),
    status: ledgerStatusEnum("status").notNull().default("POSTED"),
    remarks: text("remarks"),
    isLegacyBackfill: boolean("is_legacy_backfill").notNull().default(false),
    collectedBy: text("collected_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: text("voided_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    voidReason: text("void_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // v1.1 Cross-Member Allocation Guard target unique key
    unique("uq_receipts_id_member").on(t.id, t.memberId),
    check("chk_receipts_total_amount_pos", sql`${t.totalAmountPaise} > 0`),
    check(
      "chk_receipts_no_or_legacy",
      sql`${t.isLegacyBackfill} = TRUE OR ${t.receiptNo} IS NOT NULL`,
    ),
    check(
      "chk_receipts_void_state",
      sql`(${t.status} = 'POSTED' AND ${t.voidedAt} IS NULL AND ${t.voidedBy} IS NULL AND ${t.voidReason} IS NULL) OR (${t.status} = 'VOIDED' AND ${t.voidedAt} IS NOT NULL AND ${t.voidedBy} IS NOT NULL AND length(trim(${t.voidReason})) >= 5)`,
    ),
    uniqueIndex("uq_receipts_receipt_no")
      .on(t.receiptNo)
      .where(sql`${t.receiptNo} IS NOT NULL`),
    index("idx_receipts_paid_date")
      .on(t.paidDate.desc())
      .where(sql`${t.status} = 'POSTED'`),
    index("idx_receipts_member_date").on(t.memberId, t.paidDate.desc()),
    index("idx_receipts_method_date")
      .on(t.paymentMethod, t.paidDate.desc())
      .where(sql`${t.status} = 'POSTED'`),
    index("idx_receipts_collector").on(t.collectedBy, t.paidDate.desc()),
  ],
);

// ============================================================================
// 10. RECEIPT ALLOCATIONS (1-to-N Breakdown + v1.1 Composite FK)
// ============================================================================

export const receiptAllocations = pgTable(
  "receipt_allocations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    receiptId: bigint("receipt_id", { mode: "number" }).notNull(),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    fundCategoryId: smallint("fund_category_id")
      .notNull()
      .references(() => fundCategories.id, { onDelete: "restrict" }),
    billingYear: smallint("billing_year"),
    billingMonth: smallint("billing_month"),
    amountDueSnapshotPaise: bigint("amount_due_snapshot_paise", {
      mode: "bigint",
    }),
    allocatedPaise: bigint("allocated_paise", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // v1.1 Cross-Member Allocation Guard: allocation.member_id MUST equal receipt.member_id
    foreignKey({
      name: "fk_alloc_receipt_member",
      columns: [t.receiptId, t.memberId],
      foreignColumns: [receipts.id, receipts.memberId],
    }).onDelete("restrict"),
    check(
      "chk_alloc_billing_year",
      sql`${t.billingYear} IS NULL OR ${t.billingYear} BETWEEN 2000 AND 2100`,
    ),
    check(
      "chk_alloc_billing_month",
      sql`${t.billingMonth} IS NULL OR ${t.billingMonth} BETWEEN 1 AND 12`,
    ),
    check(
      "chk_alloc_due_snapshot_pos",
      sql`${t.amountDueSnapshotPaise} IS NULL OR ${t.amountDueSnapshotPaise} > 0`,
    ),
    check("chk_alloc_amount_pos", sql`${t.allocatedPaise} > 0`),
    check(
      "chk_alloc_period_pair",
      sql`(${t.billingYear} IS NULL) = (${t.billingMonth} IS NULL)`,
    ),
    uniqueIndex("uq_alloc_receipt_period").on(
      t.receiptId,
      t.fundCategoryId,
      sql`COALESCE(${t.billingYear}, 0)`,
      sql`COALESCE(${t.billingMonth}, 0)`,
    ),
    index("idx_alloc_period").on(
      t.fundCategoryId,
      t.billingYear,
      t.billingMonth,
      t.memberId,
    ),
    index("idx_alloc_member_period").on(
      t.memberId,
      t.billingYear,
      t.billingMonth,
    ),
    index("idx_alloc_receipt").on(t.receiptId),
  ],
);

// ============================================================================
// 11. EXPENSES (Immutable Vouchers — ON DELETE RESTRICT)
// ============================================================================

export const expenses = pgTable(
  "expenses",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    voucherNo: bigint("voucher_no", { mode: "number" })
      .notNull()
      .unique()
      .default(sql`nextval('expense_voucher_seq')`),
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    title: text("title").notNull(),
    category: text("category").notNull(),
    fundCategoryId: smallint("fund_category_id").references(
      () => fundCategories.id,
      { onDelete: "restrict" },
    ),
    amountPaise: bigint("amount_paise", { mode: "bigint" }).notNull(),
    paymentMethod: paymentMethodEnum("payment_method")
      .notNull()
      .default("CASH"),
    referenceNo: text("reference_no"),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    billAttachmentKey: text("bill_attachment_key"),
    description: text("description"),
    status: ledgerStatusEnum("status").notNull().default("POSTED"),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: text("voided_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    voidReason: text("void_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("chk_expenses_amount_pos", sql`${t.amountPaise} > 0`),
    check(
      "chk_expenses_void_state",
      sql`(${t.status} = 'POSTED' AND ${t.voidedAt} IS NULL AND ${t.voidedBy} IS NULL AND ${t.voidReason} IS NULL) OR (${t.status} = 'VOIDED' AND ${t.voidedAt} IS NOT NULL AND ${t.voidedBy} IS NOT NULL AND length(trim(${t.voidReason})) >= 5)`,
    ),
    index("idx_expenses_date")
      .on(t.expenseDate.desc())
      .where(sql`${t.status} = 'POSTED'`),
    index("idx_expenses_method_date")
      .on(t.paymentMethod, t.expenseDate.desc())
      .where(sql`${t.status} = 'POSTED'`),
    index("idx_expenses_category").on(t.category),
  ],
);

// ============================================================================
// 12. OPENING BALANCES (Cash-in-Hand & Bank/UPI Treasury Anchors)
// ============================================================================

export const openingBalances = pgTable(
  "opening_balances",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    asOfDate: date("as_of_date", { mode: "string" }).notNull(),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    fundCategoryId: smallint("fund_category_id").references(
      () => fundCategories.id,
      { onDelete: "restrict" },
    ),
    balancePaise: bigint("balance_paise", { mode: "bigint" }).notNull(),
    notes: text("notes"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_opening_balance_key").on(
      t.asOfDate,
      t.paymentMethod,
      sql`COALESCE(${t.fundCategoryId}, 0)`,
    ),
  ],
);

// ============================================================================
// 13. DPDP ACT 2023 MEMBER CONSENT LEDGER
// ============================================================================

export const memberConsents = pgTable(
  "member_consents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    purpose: consentPurposeEnum("purpose").notNull(),
    policyVersion: text("policy_version").notNull(),
    channel: text("channel").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    grantedByUserId: text("granted_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawnBy: text("withdrawn_by").references(() => users.id, {
      onDelete: "restrict",
    }),
  },
  (t) => [
    index("idx_consents_member").on(t.memberId, t.purpose, t.withdrawnAt),
  ],
);

// ============================================================================
// 14. APPEND-ONLY AUDIT LOG (Written inside EVERY mutation transaction)
// ============================================================================

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    actorRole: userRoleEnum("actor_role"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeState: jsonb("before_state"),
    afterState: jsonb("after_state"),
    requestId: uuid("request_id").notNull(),
    ipHash: text("ip_hash"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_audit_entity").on(t.entityType, t.entityId, t.createdAt.desc()),
    index("idx_audit_actor").on(t.actorUserId, t.createdAt.desc()),
  ],
);

// ============================================================================
// 15. AGGREGATE TABLE LIST & INFERRED ROW TYPES
// ============================================================================

export const ALL_SCHEMA_TABLES = [
  "users",
  "sessions",
  "accounts",
  "verifications",
  "two_factors",
  "rate_limits",
  "organization_settings",
  "households",
  "members",
  "member_fee_schedules",
  "fund_categories",
  "receipts",
  "receipt_allocations",
  "expenses",
  "opening_balances",
  "member_consents",
  "audit_logs",
] as const;

export const schema = {
  users,
  sessions,
  accounts,
  verifications,
  twoFactors,
  rateLimits,
  organizationSettings,
  households,
  members,
  memberFeeSchedules,
  fundCategories,
  receipts,
  receiptAllocations,
  expenses,
  openingBalances,
  memberConsents,
  auditLogs,
};

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Verification = typeof verifications.$inferSelect;
export type TwoFactor = typeof twoFactors.$inferSelect;
export type RateLimit = typeof rateLimits.$inferSelect;
export type OrganizationSettings = typeof organizationSettings.$inferSelect;
export type Household = typeof households.$inferSelect;
export type NewHousehold = typeof households.$inferInsert;
export type Member = typeof members.$inferSelect;
export type NewMember = typeof members.$inferInsert;
export type MemberFeeSchedule = typeof memberFeeSchedules.$inferSelect;
export type FundCategory = typeof fundCategories.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type NewReceipt = typeof receipts.$inferInsert;
export type ReceiptAllocation = typeof receiptAllocations.$inferSelect;
export type NewReceiptAllocation = typeof receiptAllocations.$inferInsert;
export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
export type OpeningBalance = typeof openingBalances.$inferSelect;
export type MemberConsent = typeof memberConsents.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
