import { sql } from "drizzle-orm";
import { db, type MahalluDb } from "@/db";
import { fundCategories, organizationSettings } from "@/db/schema";

export type SeedDatabase = Pick<MahalluDb, "insert" | "select">;

export interface CoreFundCategorySeed {
  readonly code:
    | "MONTHLY_VARI"
    | "ZAKAT"
    | "SADAQAH"
    | "RAMADAN_EID"
    | "MASJID_MAINTENANCE"
    | "NIKAH_BURIAL";
  readonly nameEn: string;
  readonly nameMl: string;
  readonly requiresBillingPeriod: boolean;
  readonly isActive: boolean;
  readonly sortOrder: number;
}

/**
 * All 6 locked V1 Mahallu fund categories (English + Malayalam).
 */
export const CORE_FUND_CATEGORIES: readonly CoreFundCategorySeed[] = [
  {
    code: "MONTHLY_VARI",
    nameEn: "Monthly Vari",
    nameMl: "മാസവരി",
    requiresBillingPeriod: true,
    isActive: true,
    sortOrder: 1,
  },
  {
    code: "ZAKAT",
    nameEn: "Zakat",
    nameMl: "സകാത്ത്",
    requiresBillingPeriod: false,
    isActive: true,
    sortOrder: 2,
  },
  {
    code: "SADAQAH",
    nameEn: "Sadaqah / General Donation",
    nameMl: "സ്വദഖ / പൊതു സംഭാവന",
    requiresBillingPeriod: false,
    isActive: true,
    sortOrder: 3,
  },
  {
    code: "RAMADAN_EID",
    nameEn: "Ramadan & Eid Fund",
    nameMl: "റമദാൻ & പെരുന്നാൾ ഫണ്ട്",
    requiresBillingPeriod: false,
    isActive: true,
    sortOrder: 4,
  },
  {
    code: "MASJID_MAINTENANCE",
    nameEn: "Masjid & Madrasa Maintenance",
    nameMl: "പള്ളി & മദ്രസ പരിപാലനം",
    requiresBillingPeriod: false,
    isActive: true,
    sortOrder: 5,
  },
  {
    code: "NIKAH_BURIAL",
    nameEn: "Nikah & Qabarstan Welfare",
    nameMl: "നിക്കാഹ് & ഖബർസ്ഥാൻ ക്ഷേമം",
    requiresBillingPeriod: false,
    isActive: true,
    sortOrder: 6,
  },
] as const;

export const DEFAULT_ORGANIZATION_SETTINGS = {
  id: 1,
  mahalluNameEn: "[MAHALLU JAMA-ATH NAME PLACEHOLDER]",
  mahalluNameMl: "[മഹല്ല് ജമാഅത്ത് പേര്]",
  addressEn: "[Locality, District, Kerala – PIN]",
  addressMl: "[സ്ഥലം, ജില്ല, കേരളം]",
  receiptBookSize: 50,
  grievanceOfficerName: "[Grievance Officer Name]",
  grievanceOfficerContact: "[grievance@mahallu.example]",
  privacyPolicyVersion: "1.0",
} as const;

export interface SeedCoreDataResult {
  fundCategoriesCount: number;
  fundCategoryByCode: Record<CoreFundCategorySeed["code"], number>;
}

/**
 * Idempotently seeds/upserts the 6 locked V1 `fund_categories` and ensures
 * the singleton `organization_settings` (`id = 1`) row exists without
 * overwriting customized branding on subsequent runs.
 */
export async function seedCoreData(
  database: SeedDatabase = db,
): Promise<SeedCoreDataResult> {
  await database
    .insert(fundCategories)
    .values([...CORE_FUND_CATEGORIES])
    .onConflictDoUpdate({
      target: fundCategories.code,
      set: {
        nameEn: sql`excluded.name_en`,
        nameMl: sql`excluded.name_ml`,
        requiresBillingPeriod: sql`excluded.requires_billing_period`,
        isActive: sql`excluded.is_active`,
        sortOrder: sql`excluded.sort_order`,
      },
    });

  await database
    .insert(organizationSettings)
    .values({ ...DEFAULT_ORGANIZATION_SETTINGS })
    .onConflictDoNothing({ target: organizationSettings.id });

  const rows = await database
    .select({
      id: fundCategories.id,
      code: fundCategories.code,
    })
    .from(fundCategories);

  const byCode = {} as Record<CoreFundCategorySeed["code"], number>;
  for (const row of rows) {
    const match = CORE_FUND_CATEGORIES.find((item) => item.code === row.code);
    if (match) {
      byCode[match.code] = row.id;
    }
  }

  return {
    fundCategoriesCount: Object.keys(byCode).length,
    fundCategoryByCode: byCode,
  };
}
