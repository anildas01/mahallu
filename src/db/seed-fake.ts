import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { config as loadEnv } from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { createDbPool, isLocalHostUrl, type MahalluDb } from "@/db";
import * as schemaModule from "@/db/schema";
import {
  accounts,
  auditLogs,
  expenses,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  openingBalances,
  receiptAllocations,
  receipts,
  users,
  type ConsentPurpose,
  type MemberStatus,
  type UserRole,
} from "@/db/schema";
import { seedCoreData } from "@/db/seed-funds";
import { FatalSecurityError, assertSecureRuntimeEnv } from "@/lib/env";

// LOCAL-DEV-ONLY FAKE SEED PASSWORD — strictly for isolated local fake data seeding.
// NEVER used in staging/production runtime auth. Override locally via DEV_SEED_PASSWORD.
const LOCAL_DEV_ONLY_FAKE_SEED_PASSWORD = "DevOnly!Mahallu2026";

/**
 * Hard safety guard preventing fake dev data from EVER touching production
 * or any non-localhost database unless `--allow-staging` is explicitly passed
 * in a non-production environment.
 */
export function assertSafeSeedTarget(
  connectionString: string,
  argv: readonly string[] = process.argv,
  env: Record<string, string | undefined> = process.env,
): void {
  assertSecureRuntimeEnv(env);

  if (env.NODE_ENV === "production") {
    throw new FatalSecurityError(
      "REFUSED TO SEED: `seed-fake` is permanently prohibited when NODE_ENV=production.",
    );
  }

  const trimmed = connectionString.trim();
  if (!trimmed) {
    throw new Error(
      "Missing database URL. Set DATABASE_ADMIN_URL or DATABASE_URL in `.env.local`.",
    );
  }

  const allowStaging = argv.includes("--allow-staging");
  if (!isLocalHostUrl(trimmed) && !allowStaging) {
    throw new FatalSecurityError(
      "REFUSED TO SEED: Target database host is not localhost/127.0.0.1. " +
        "Fake dev data must NEVER run against production. Pass `--allow-staging` explicitly only for isolated staging databases.",
    );
  }
}

interface FakeUserSeed {
  id: string;
  username: string;
  displayUsername: string;
  email: string;
  name: string;
  role: UserRole;
  collectorCode: string | null;
}

const FAKE_USERS: readonly FakeUserSeed[] = [
  {
    id: "usr-seed-president",
    username: "president",
    displayUsername: "president",
    email: "president@mahallu.local",
    name: "Demo President (Admin)",
    role: "PRESIDENT_ADMIN",
    collectorCode: null,
  },
  {
    id: "usr-seed-secretary",
    username: "secretary",
    displayUsername: "secretary",
    email: "secretary@mahallu.local",
    name: "Demo Secretary",
    role: "SECRETARY",
    collectorCode: null,
  },
  {
    id: "usr-seed-treasurer",
    username: "treasurer",
    displayUsername: "treasurer",
    email: "treasurer@mahallu.local",
    name: "Demo Treasurer",
    role: "TREASURER",
    collectorCode: null,
  },
  {
    id: "usr-seed-collector",
    username: "collector",
    displayUsername: "collector",
    email: "collector@mahallu.local",
    name: "Demo Field Collector",
    role: "COLLECTOR",
    collectorCode: "COL-01",
  },
  {
    id: "usr-seed-auditor",
    username: "auditor",
    displayUsername: "auditor",
    email: "auditor@mahallu.local",
    name: "Demo Internal Auditor",
    role: "AUDITOR",
    collectorCode: null,
  },
];

const FAKE_HOUSEHOLDS = [
  {
    wardNo: "01",
    houseNo: "101",
    houseNameEn: "Palm Grove Manzil (Demo)",
    houseNameMl: "പാം ഗ്രോവ് മൻസിൽ (ഡെമോ)",
    address: "Ward 01, North Road, Demo Locality, Kerala",
  },
  {
    wardNo: "01",
    houseNo: "102",
    houseNameEn: "Emerald Villa (Demo)",
    houseNameMl: "എമറാൾഡ് വില്ല (ഡെമോ)",
    address: "Ward 01, Masjid Lane, Demo Locality, Kerala",
  },
  {
    wardNo: "02",
    houseNo: "201",
    houseNameEn: "River View House (Demo)",
    houseNameMl: "റിവർ വ്യൂ ഹൗസ് (ഡെമോ)",
    address: "Ward 02, Canal Side, Demo Locality, Kerala",
  },
  {
    wardNo: "02",
    houseNo: "204",
    houseNameEn: "Crescent Cottage (Demo)",
    houseNameMl: "ക്രസന്റ് കോട്ടേജ് (ഡെമോ)",
    address: "Ward 02, School Junction, Demo Locality, Kerala",
  },
  {
    wardNo: "03",
    houseNo: "305",
    houseNameEn: "Green Orchard Bhavan (Demo)",
    houseNameMl: "ഗ്രീൻ ഓർച്ചാർഡ് ഭവൻ (ഡെമോ)",
    address: "Ward 03, Market Road, Demo Locality, Kerala",
  },
  {
    wardNo: "03",
    houseNo: "309",
    houseNameEn: "Banyan Shade House (Demo)",
    houseNameMl: "ബനിയൻ ഷെയ്ഡ് ഹൗസ് (ഡെമോ)",
    address: "Ward 03, West Cross, Demo Locality, Kerala",
  },
  {
    wardNo: "04",
    houseNo: "402",
    houseNameEn: "Hillside Manzil (Demo)",
    houseNameMl: "ഹിൽസൈഡ് മൻസിൽ (ഡെമോ)",
    address: "Ward 04, Hill View Lane, Demo Locality, Kerala",
  },
  {
    wardNo: "04",
    houseNo: "408",
    houseNameEn: "Garden Lane Villa (Demo)",
    houseNameMl: "ഗാർഡൻ ലെയ്ൻ വില്ല (ഡെമോ)",
    address: "Ward 04, South Bypass, Demo Locality, Kerala",
  },
] as const;

interface FakeMemberSeed {
  householdIdx: number;
  memberCode: string;
  nameEn: string;
  nameMl: string;
  phoneE164: string;
  isHeadOfHousehold: boolean;
  currentMonthlyPaise: bigint;
  priorMonthlyPaise?: bigint;
  status: MemberStatus;
  joinedDate: string;
  consents: readonly ConsentPurpose[];
}

const FAKE_MEMBERS: readonly FakeMemberSeed[] = [
  {
    householdIdx: 0,
    memberCode: "MH-9001",
    nameEn: "Demo Member 01 (Ameen)",
    nameMl: "ഡെമോ അംഗം 01 (അമീൻ)",
    phoneE164: "+919000000101",
    isHeadOfHousehold: true,
    priorMonthlyPaise: 20_000n,
    currentMonthlyPaise: 25_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS", "DUES_REMINDERS"],
  },
  {
    householdIdx: 0,
    memberCode: "MH-9002",
    nameEn: "Demo Member 02 (Salim)",
    nameMl: "ഡെമോ അംഗം 02 (സലീം)",
    phoneE164: "+919000000102",
    isHeadOfHousehold: false,
    currentMonthlyPaise: 20_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS"],
  },
  {
    householdIdx: 1,
    memberCode: "MH-9003",
    nameEn: "Demo Member 03 (Faisal)",
    nameMl: "ഡെമോ അംഗം 03 (ഫൈസൽ)",
    phoneE164: "+919000000103",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 30_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS", "DUES_REMINDERS"],
  },
  {
    householdIdx: 2,
    memberCode: "MH-9004",
    nameEn: "Demo Member 04 (Rashid)",
    nameMl: "ഡെമോ അംഗം 04 (റാഷിദ്)",
    phoneE164: "+919000000104",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 25_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER"],
  },
  {
    householdIdx: 3,
    memberCode: "MH-9005",
    nameEn: "Demo Member 05 (Najeeb)",
    nameMl: "ഡെമോ അംഗം 05 (നജീബ്)",
    phoneE164: "+919000000105",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 50_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS"],
  },
  {
    householdIdx: 4,
    memberCode: "MH-9006",
    nameEn: "Demo Member 06 (Haris)",
    nameMl: "ഡെമോ അംഗം 06 (ഹാരിസ്)",
    phoneE164: "+919000000106",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 20_000n,
    status: "ACTIVE",
    joinedDate: "2025-03-01",
    consents: ["CORE_LEDGER", "DUES_REMINDERS"],
  },
  {
    householdIdx: 4,
    memberCode: "MH-9007",
    nameEn: "Demo Member 07 (Shafi)",
    nameMl: "ഡെമോ അംഗം 07 (ഷാഫി)",
    phoneE164: "+919000000107",
    isHeadOfHousehold: false,
    currentMonthlyPaise: 20_000n,
    status: "ACTIVE",
    joinedDate: "2025-06-01",
    consents: ["CORE_LEDGER"],
  },
  {
    householdIdx: 5,
    memberCode: "MH-9008",
    nameEn: "Demo Member 08 (Kareem)",
    nameMl: "ഡെമോ അംഗം 08 (കരീം)",
    phoneE164: "+919000000108",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 25_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS"],
  },
  {
    householdIdx: 6,
    memberCode: "MH-9009",
    nameEn: "Demo Member 09 (Jaleel)",
    nameMl: "ഡെമോ അംഗം 09 (ജലീൽ)",
    phoneE164: "+919000000109",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 30_000n,
    status: "ACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER", "WHATSAPP_RECEIPTS", "DUES_REMINDERS"],
  },
  {
    householdIdx: 7,
    memberCode: "MH-9010",
    nameEn: "Demo Member 10 (Basheer)",
    nameMl: "ഡെമോ അംഗം 10 (ബഷീർ)",
    phoneE164: "+919000000110",
    isHeadOfHousehold: true,
    currentMonthlyPaise: 20_000n,
    status: "INACTIVE",
    joinedDate: "2025-01-01",
    consents: ["CORE_LEDGER"],
  },
];

function computeBookAndPage(
  receiptNo: number,
  bookSize: number,
): { bookNo: number; pageNo: number } {
  const zeroBased = Math.max(0, receiptNo - 1);
  return {
    bookNo: Math.floor(zeroBased / bookSize) + 1,
    pageNo: (zeroBased % bookSize) + 1,
  };
}

function hashDemoIp(ip: string): string {
  return createHash("sha256").update(`mahallu-dev-seed:${ip}`).digest("hex");
}

export async function seedFakeData(
  database: MahalluDb,
  passwordOverride?: string,
): Promise<{
  usersSeeded: number;
  householdsSeeded: number;
  membersSeeded: number;
  receiptsSeeded: number;
  expensesSeeded: number;
}> {
  // 1. Seed 6 locked V1 fund categories & singleton organization_settings
  const { fundCategoryByCode } = await seedCoreData(database);

  // 2. Seed 5 committee users (all 5 RBAC roles) + Better Auth credential accounts
  const rawPassword =
    passwordOverride?.trim() ||
    process.env.DEV_SEED_PASSWORD?.trim() ||
    LOCAL_DEV_ONLY_FAKE_SEED_PASSWORD;
  const hashedPassword = await hashPassword(rawPassword);

  for (const u of FAKE_USERS) {
    await database
      .insert(users)
      .values({
        id: u.id,
        name: u.name,
        email: u.email,
        emailVerified: true,
        username: u.username,
        displayUsername: u.displayUsername,
        role: u.role,
        banned: false,
        twoFactorEnabled: false,
        collectorCode: u.collectorCode,
        isActive: true,
      })
      .onConflictDoNothing({ target: users.id });

    await database
      .insert(accounts)
      .values({
        id: `acc-${u.id}`,
        accountId: u.id,
        providerId: "credential",
        userId: u.id,
        password: hashedPassword,
      })
      .onConflictDoNothing({ target: accounts.id });
  }

  // Idempotency check: if demo member MH-9001 already exists, skip domain fixture duplication
  const existingSeedMember = await database
    .select({ id: members.id })
    .from(members)
    .where(eq(members.memberCode, "MH-9001"))
    .limit(1);

  if (existingSeedMember.length > 0) {
    return {
      usersSeeded: FAKE_USERS.length,
      householdsSeeded: 0,
      membersSeeded: 0,
      receiptsSeeded: 0,
      expensesSeeded: 0,
    };
  }

  const secretaryId = "usr-seed-secretary";
  const treasurerId = "usr-seed-treasurer";
  const collectorId = "usr-seed-collector";
  const presidentId = "usr-seed-president";

  // 3. Seed 8 fake households
  const insertedHouseholds = await database
    .insert(households)
    .values(
      FAKE_HOUSEHOLDS.map((h) => ({
        wardNo: h.wardNo,
        houseNo: h.houseNo,
        houseNameEn: h.houseNameEn,
        houseNameMl: h.houseNameMl,
        address: h.address,
        createdBy: secretaryId,
      })),
    )
    .returning({ id: households.id });

  // 4. Seed 10 fake members + effective-dated fee schedules + DPDP consents
  const memberIdsByCode = new Map<string, number>();

  for (const m of FAKE_MEMBERS) {
    const household = insertedHouseholds[m.householdIdx];
    if (!household) {
      throw new Error(`Missing seeded household at index ${m.householdIdx}`);
    }
    const [inserted] = await database
      .insert(members)
      .values({
        householdId: household.id,
        memberCode: m.memberCode,
        nameEn: m.nameEn,
        nameMl: m.nameMl,
        phoneE164: m.phoneE164,
        isHeadOfHousehold: m.isHeadOfHousehold,
        isAdultAttested: true,
        currentMonthlyPaise: m.currentMonthlyPaise,
        status: m.status,
        joinedDate: m.joinedDate,
        createdBy: secretaryId,
      })
      .returning({ id: members.id });

    memberIdsByCode.set(m.memberCode, inserted.id);

    if (m.priorMonthlyPaise) {
      // Demonstrates effective-dated fee raise (₹200 in 2025 -> ₹250 from Jan 2026)
      await database.insert(memberFeeSchedules).values([
        {
          memberId: inserted.id,
          monthlyAmountPaise: m.priorMonthlyPaise,
          effectiveFrom: "2025-01-01",
          effectiveTo: "2025-12-31",
          createdBy: secretaryId,
        },
        {
          memberId: inserted.id,
          monthlyAmountPaise: m.currentMonthlyPaise,
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          createdBy: secretaryId,
        },
      ]);
    } else {
      await database.insert(memberFeeSchedules).values({
        memberId: inserted.id,
        monthlyAmountPaise: m.currentMonthlyPaise,
        effectiveFrom: m.joinedDate,
        effectiveTo: null,
        createdBy: secretaryId,
      });
    }

    await database.insert(memberConsents).values(
      m.consents.map((purpose) => ({
        memberId: inserted.id,
        purpose,
        policyVersion: "1.0",
        channel: "PAPER_FORM",
        grantedByUserId: secretaryId,
      })),
    );
  }

  // 5. Seed opening balances (2026-01-01 treasury anchors)
  await database
    .insert(openingBalances)
    .values([
      {
        asOfDate: "2026-01-01",
        paymentMethod: "CASH",
        fundCategoryId: null,
        balancePaise: 15_000_000n, // ₹1,50,000
        notes: "Demo FY2026 opening cash-in-hand anchor",
        createdBy: treasurerId,
      },
      {
        asOfDate: "2026-01-01",
        paymentMethod: "UPI",
        fundCategoryId: null,
        balancePaise: 8_500_000n, // ₹85,000
        notes: "Demo FY2026 opening UPI pool anchor",
        createdBy: treasurerId,
      },
      {
        asOfDate: "2026-01-01",
        paymentMethod: "BANK_TRANSFER",
        fundCategoryId: null,
        balancePaise: 32_000_000n, // ₹3,20,000
        notes: "Demo FY2026 opening Jama-ath bank balance",
        createdBy: treasurerId,
      },
    ])
    .onConflictDoNothing();

  // 6. Seed sample receipts + multi-month / partial / multi-fund allocations
  const requireMemberId = (code: string): number => {
    const id = memberIdsByCode.get(code);
    if (id === undefined) {
      throw new Error(`Missing seeded member ID for ${code}`);
    }
    return id;
  };
  const m1 = requireMemberId("MH-9001");
  const m3 = requireMemberId("MH-9003");
  const m5 = requireMemberId("MH-9005");
  const m8 = requireMemberId("MH-9008");

  const variId = fundCategoryByCode.MONTHLY_VARI;
  const zakatId = fundCategoryByCode.ZAKAT;
  const sadaqahId = fundCategoryByCode.SADAQAH;
  const maintId = fundCategoryByCode.MASJID_MAINTENANCE;

  const bookSize = 50;

  // Receipt 1: Multi-month Monthly Vari (Jan + Feb 2026) in CASH
  const [rcpt1] = await database
    .insert(receipts)
    .values({
      idempotencyKey: "11111111-1111-4111-8111-111111111101",
      memberId: m1,
      totalAmountPaise: 50_000n,
      paymentMethod: "CASH",
      paidDate: "2026-02-06",
      status: "POSTED",
      remarks: "Demo 2-month Monthly Vari collection",
      collectedBy: collectorId,
    })
    .returning({ id: receipts.id, receiptNo: receipts.receiptNo });

  if (rcpt1.receiptNo !== null) {
    const bp = computeBookAndPage(rcpt1.receiptNo, bookSize);
    await database
      .update(receipts)
      .set(bp)
      .where(eq(receipts.id, rcpt1.id));
  }

  await database.insert(receiptAllocations).values([
    {
      receiptId: rcpt1.id,
      memberId: m1,
      fundCategoryId: variId,
      billingYear: 2026,
      billingMonth: 1,
      amountDueSnapshotPaise: 25_000n,
      allocatedPaise: 25_000n,
    },
    {
      receiptId: rcpt1.id,
      memberId: m1,
      fundCategoryId: variId,
      billingYear: 2026,
      billingMonth: 2,
      amountDueSnapshotPaise: 25_000n,
      allocatedPaise: 25_000n,
    },
  ]);

  // Receipt 2: Partial installment Monthly Vari (₹150 of ₹300) via UPI
  const [rcpt2] = await database
    .insert(receipts)
    .values({
      idempotencyKey: "11111111-1111-4111-8111-111111111102",
      memberId: m3,
      totalAmountPaise: 15_000n,
      paymentMethod: "UPI",
      utrReference: "DEMO-UTR-40260207001",
      paidDate: "2026-02-07",
      status: "POSTED",
      remarks: "Demo partial installment via UPI",
      collectedBy: collectorId,
    })
    .returning({ id: receipts.id, receiptNo: receipts.receiptNo });

  if (rcpt2.receiptNo !== null) {
    const bp = computeBookAndPage(rcpt2.receiptNo, bookSize);
    await database
      .update(receipts)
      .set(bp)
      .where(eq(receipts.id, rcpt2.id));
  }

  await database.insert(receiptAllocations).values({
    receiptId: rcpt2.id,
    memberId: m3,
    fundCategoryId: variId,
    billingYear: 2026,
    billingMonth: 1,
    amountDueSnapshotPaise: 30_000n,
    allocatedPaise: 15_000n,
  });

  // Receipt 3: Multi-fund (Monthly Vari + Zakat) via BANK_TRANSFER
  const [rcpt3] = await database
    .insert(receipts)
    .values({
      idempotencyKey: "11111111-1111-4111-8111-111111111103",
      memberId: m5,
      totalAmountPaise: 250_000n,
      paymentMethod: "BANK_TRANSFER",
      utrReference: "DEMO-NEFT-99002211",
      paidDate: "2026-02-10",
      status: "POSTED",
      remarks: "Demo combined Monthly Vari and Zakat transfer",
      collectedBy: treasurerId,
    })
    .returning({ id: receipts.id, receiptNo: receipts.receiptNo });

  if (rcpt3.receiptNo !== null) {
    const bp = computeBookAndPage(rcpt3.receiptNo, bookSize);
    await database
      .update(receipts)
      .set(bp)
      .where(eq(receipts.id, rcpt3.id));
  }

  await database.insert(receiptAllocations).values([
    {
      receiptId: rcpt3.id,
      memberId: m5,
      fundCategoryId: variId,
      billingYear: 2026,
      billingMonth: 1,
      amountDueSnapshotPaise: 50_000n,
      allocatedPaise: 50_000n,
    },
    {
      receiptId: rcpt3.id,
      memberId: m5,
      fundCategoryId: zakatId,
      billingYear: null,
      billingMonth: null,
      amountDueSnapshotPaise: null,
      allocatedPaise: 200_000n,
    },
  ]);

  // Receipt 4: Sadaqah + Masjid Maintenance in CASH
  const [rcpt4] = await database
    .insert(receipts)
    .values({
      idempotencyKey: "11111111-1111-4111-8111-111111111104",
      memberId: m8,
      totalAmountPaise: 100_000n,
      paymentMethod: "CASH",
      paidDate: "2026-02-13",
      status: "POSTED",
      remarks: "Demo Friday Sadaqah and Maintenance contribution",
      collectedBy: collectorId,
    })
    .returning({ id: receipts.id, receiptNo: receipts.receiptNo });

  if (rcpt4.receiptNo !== null) {
    const bp = computeBookAndPage(rcpt4.receiptNo, bookSize);
    await database
      .update(receipts)
      .set(bp)
      .where(eq(receipts.id, rcpt4.id));
  }

  await database.insert(receiptAllocations).values([
    {
      receiptId: rcpt4.id,
      memberId: m8,
      fundCategoryId: sadaqahId,
      billingYear: null,
      billingMonth: null,
      amountDueSnapshotPaise: null,
      allocatedPaise: 50_000n,
    },
    {
      receiptId: rcpt4.id,
      memberId: m8,
      fundCategoryId: maintId,
      billingYear: null,
      billingMonth: null,
      amountDueSnapshotPaise: null,
      allocatedPaise: 50_000n,
    },
  ]);

  // Receipt 5: VOIDED receipt sample (append-only audit demonstration)
  const [rcpt5] = await database
    .insert(receipts)
    .values({
      idempotencyKey: "11111111-1111-4111-8111-111111111105",
      memberId: m8,
      totalAmountPaise: 25_000n,
      paymentMethod: "CASH",
      paidDate: "2026-02-13",
      status: "VOIDED",
      remarks: "Demo duplicate entry subsequently voided",
      collectedBy: collectorId,
      voidedAt: new Date("2026-02-13T10:30:00.000Z"),
      voidedBy: treasurerId,
      voidReason: "Demo duplicate cash entry voided by treasurer",
    })
    .returning({ id: receipts.id, receiptNo: receipts.receiptNo });

  if (rcpt5.receiptNo !== null) {
    const bp = computeBookAndPage(rcpt5.receiptNo, bookSize);
    await database
      .update(receipts)
      .set(bp)
      .where(eq(receipts.id, rcpt5.id));
  }

  await database.insert(receiptAllocations).values({
    receiptId: rcpt5.id,
    memberId: m8,
    fundCategoryId: variId,
    billingYear: 2026,
    billingMonth: 2,
    amountDueSnapshotPaise: 25_000n,
    allocatedPaise: 25_000n,
  });

  // 7. Seed sample expenses
  const seededExpenses = await database
    .insert(expenses)
    .values([
      {
        idempotencyKey: "22222222-2222-4222-8222-222222222201",
        title: "Demo Imam & Muezzin Monthly Honorarium",
        category: "Salary",
        fundCategoryId: variId,
        amountPaise: 2_500_000n, // ₹25,000
        paymentMethod: "BANK_TRANSFER",
        referenceNo: "DEMO-SAL-202601",
        expenseDate: "2026-02-01",
        description: "Demo synthetic monthly staff honorarium disbursement",
        status: "POSTED",
        recordedBy: treasurerId,
      },
      {
        idempotencyKey: "22222222-2222-4222-8222-222222222202",
        title: "Demo KSEB Electricity & Water Bill",
        category: "Electricity/Water",
        fundCategoryId: maintId,
        amountPaise: 425_000n, // ₹4,250
        paymentMethod: "UPI",
        referenceNo: "DEMO-KSEB-202602",
        expenseDate: "2026-02-08",
        description: "Demo synthetic bi-monthly utility payment",
        status: "POSTED",
        recordedBy: treasurerId,
      },
      {
        idempotencyKey: "22222222-2222-4222-8222-222222222203",
        title: "Demo Zakat Medical Assistance Payout",
        category: "Charity/Zakat Payout",
        fundCategoryId: zakatId,
        amountPaise: 150_000n, // ₹1,500
        paymentMethod: "CASH",
        expenseDate: "2026-02-12",
        description: "Demo synthetic committee-approved Zakat welfare payout",
        status: "POSTED",
        recordedBy: treasurerId,
      },
      {
        idempotencyKey: "22222222-2222-4222-8222-222222222204",
        title: "Demo Voided Sound System Quote",
        category: "Maintenance",
        fundCategoryId: maintId,
        amountPaise: 180_000n, // ₹1,800
        paymentMethod: "CASH",
        expenseDate: "2026-02-14",
        description: "Demo voucher voided after vendor cancellation",
        status: "VOIDED",
        recordedBy: treasurerId,
        voidedAt: new Date("2026-02-14T12:00:00.000Z"),
        voidedBy: presidentId,
        voidReason: "Demo vendor cancelled quotation before payment",
      },
    ])
    .returning({ id: expenses.id });

  // 8. Seed sample append-only audit logs
  const demoIpHash = hashDemoIp("127.0.0.1");
  await database.insert(auditLogs).values([
    {
      actorUserId: presidentId,
      actorRole: "PRESIDENT_ADMIN",
      action: "USER_CREATED",
      entityType: "user",
      entityId: collectorId,
      beforeState: null,
      afterState: { username: "collector", role: "COLLECTOR", isActive: true },
      requestId: "33333333-3333-4333-8333-333333333301",
      ipHash: demoIpHash,
    },
    {
      actorUserId: secretaryId,
      actorRole: "SECRETARY",
      action: "MEMBER_CREATED",
      entityType: "member",
      entityId: String(m1),
      beforeState: null,
      afterState: { memberCode: "MH-9001", status: "ACTIVE" },
      requestId: "33333333-3333-4333-8333-333333333302",
      ipHash: demoIpHash,
    },
    {
      actorUserId: collectorId,
      actorRole: "COLLECTOR",
      action: "RECEIPT_POSTED",
      entityType: "receipt",
      entityId: String(rcpt1.id),
      beforeState: null,
      afterState: { receiptNo: rcpt1.receiptNo, totalAmountPaise: "50000" },
      requestId: "33333333-3333-4333-8333-333333333303",
      ipHash: demoIpHash,
    },
    {
      actorUserId: treasurerId,
      actorRole: "TREASURER",
      action: "RECEIPT_VOIDED",
      entityType: "receipt",
      entityId: String(rcpt5.id),
      beforeState: { status: "POSTED" },
      afterState: {
        status: "VOIDED",
        voidReason: "Demo duplicate cash entry voided by treasurer",
      },
      requestId: "33333333-3333-4333-8333-333333333304",
      ipHash: demoIpHash,
    },
    {
      actorUserId: treasurerId,
      actorRole: "TREASURER",
      action: "EXPENSE_POSTED",
      entityType: "expense",
      entityId: String(seededExpenses[0].id),
      beforeState: null,
      afterState: { category: "Salary", amountPaise: "2500000" },
      requestId: "33333333-3333-4333-8333-333333333305",
      ipHash: demoIpHash,
    },
  ]);

  return {
    usersSeeded: FAKE_USERS.length,
    householdsSeeded: insertedHouseholds.length,
    membersSeeded: FAKE_MEMBERS.length,
    receiptsSeeded: 5,
    expensesSeeded: seededExpenses.length,
  };
}

async function runCli(): Promise<void> {
  // Load `.env.local` exclusively — never loads legacy `.env`
  loadEnv({ path: ".env.local" });

  const targetUrl =
    process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL || "";
  assertSafeSeedTarget(targetUrl, process.argv, process.env);

  const pool = createDbPool(targetUrl);
  const database = drizzle(pool, { schema: schemaModule });

  try {
    const summary = await seedFakeData(database);
    console.info("[seed-fake] Complete:", summary);
  } finally {
    await pool.end();
  }
}

const isMainModule =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli().catch((error: unknown) => {
    console.error("[seed-fake] Aborted:", error);
    process.exitCode = 1;
  });
}
