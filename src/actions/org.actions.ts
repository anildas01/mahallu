"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { organizationSettings } from "@/db/schema";
import { DEFAULT_ORGANIZATION_SETTINGS } from "@/db/seed-funds";
import {
  updateOrgSettingsSchema,
  updatePresidentSignatureSchema,
  validateSignatureImageDataUrl,
  type OrgSettingsDto,
  type PublicPrivacyNoticeDto,
} from "@/lib/member-validation";
import { ALL_ROLES, type Role } from "@/lib/rbac";
import {
  err,
  formatZodFieldErrors,
  ok,
  type ActionResult,
} from "@/lib/result";
import {
  getRequestClientIp,
  hashIp,
  insertAuditLog,
  requireSession,
} from "@/lib/session";

const ORG_SETTINGS_WRITE_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
];

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Revalidation is a no-op outside Next.js request lifecycle (e.g., Vitest).
  }
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toOrgSettingsDto(
  row?: typeof organizationSettings.$inferSelect,
): OrgSettingsDto {
  if (!row) {
    return {
      id: DEFAULT_ORGANIZATION_SETTINGS.id,
      mahalluNameEn: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
      mahalluNameMl: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
      addressEn: DEFAULT_ORGANIZATION_SETTINGS.addressEn,
      addressMl: DEFAULT_ORGANIZATION_SETTINGS.addressMl,
      registrationNo: null,
      receiptBookSize: DEFAULT_ORGANIZATION_SETTINGS.receiptBookSize,
      upiVpa: null,
      upiPayeeName: null,
      grievanceOfficerName: DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
      grievanceOfficerContact:
        DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
      privacyPolicyVersion: DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
      presidentSignatureDataUrl: null,
      presidentSignatoryName: null,
      presidentSignatoryTitle: "President",
      presidentSignatureUpdatedAt: null,
      updatedByUserId: null,
      updatedAt: null,
    };
  }

  return {
    id: row.id,
    mahalluNameEn: row.mahalluNameEn,
    mahalluNameMl: row.mahalluNameMl,
    addressEn: row.addressEn,
    addressMl: row.addressMl,
    registrationNo: row.registrationNo ?? null,
    receiptBookSize: row.receiptBookSize,
    upiVpa: row.upiVpa ?? null,
    upiPayeeName: row.upiPayeeName ?? null,
    grievanceOfficerName: row.grievanceOfficerName,
    grievanceOfficerContact: row.grievanceOfficerContact,
    privacyPolicyVersion: row.privacyPolicyVersion,
    presidentSignatureDataUrl: row.presidentSignatureDataUrl ?? null,
    presidentSignatoryName: row.presidentSignatoryName ?? null,
    presidentSignatoryTitle: row.presidentSignatoryTitle ?? "President",
    presidentSignatureUpdatedAt: toIsoOrNull(row.presidentSignatureUpdatedAt),
    updatedByUserId: row.updatedByUserId ?? null,
    updatedAt: toIsoOrNull(row.updatedAt),
  };
}

/**
 * Public read helper strictly for the unauthenticated `/privacy` DPDP Notice page.
 * Returns ONLY non-sensitive Mahallu identity and Grievance Officer fields —
 * never exposes UPI VPA, receipt book configuration, or internal user IDs.
 */
export async function getPublicPrivacyNoticeData(): Promise<PublicPrivacyNoticeDto> {
  try {
    const rows = await db
      .select({
        mahalluNameEn: organizationSettings.mahalluNameEn,
        mahalluNameMl: organizationSettings.mahalluNameMl,
        addressEn: organizationSettings.addressEn,
        addressMl: organizationSettings.addressMl,
        registrationNo: organizationSettings.registrationNo,
        grievanceOfficerName: organizationSettings.grievanceOfficerName,
        grievanceOfficerContact: organizationSettings.grievanceOfficerContact,
        privacyPolicyVersion: organizationSettings.privacyPolicyVersion,
        updatedAt: organizationSettings.updatedAt,
      })
      .from(organizationSettings)
      .where(eq(organizationSettings.id, 1))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return {
        mahalluNameEn: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
        mahalluNameMl: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
        addressEn: DEFAULT_ORGANIZATION_SETTINGS.addressEn,
        addressMl: DEFAULT_ORGANIZATION_SETTINGS.addressMl,
        registrationNo: null,
        grievanceOfficerName:
          DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
        grievanceOfficerContact:
          DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
        privacyPolicyVersion:
          DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
        updatedAt: null,
      };
    }

    return {
      mahalluNameEn: row.mahalluNameEn,
      mahalluNameMl: row.mahalluNameMl,
      addressEn: row.addressEn,
      addressMl: row.addressMl,
      registrationNo: row.registrationNo ?? null,
      grievanceOfficerName: row.grievanceOfficerName,
      grievanceOfficerContact: row.grievanceOfficerContact,
      privacyPolicyVersion: row.privacyPolicyVersion,
      updatedAt: toIsoOrNull(row.updatedAt),
    };
  } catch {
    return {
      mahalluNameEn: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
      mahalluNameMl: DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
      addressEn: DEFAULT_ORGANIZATION_SETTINGS.addressEn,
      addressMl: DEFAULT_ORGANIZATION_SETTINGS.addressMl,
      registrationNo: null,
      grievanceOfficerName: DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
      grievanceOfficerContact:
        DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
      privacyPolicyVersion: DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
      updatedAt: null,
    };
  }
}

export async function getOrgSettingsAction(): Promise<
  ActionResult<OrgSettingsDto>
> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  try {
    const rows = await db
      .select()
      .from(organizationSettings)
      .where(eq(organizationSettings.id, 1))
      .limit(1);

    return ok(toOrgSettingsDto(rows[0]), authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load organization settings.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function updateOrgSettingsAction(
  input: unknown,
): Promise<ActionResult<OrgSettingsDto>> {
  const authResult = await requireSession(ORG_SETTINGS_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = updateOrgSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted organization settings fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.id, 1))
        .limit(1);
      const existing = existingRows[0];

      const [saved] = await tx
        .insert(organizationSettings)
        .values({
          id: 1,
          mahalluNameEn: data.mahalluNameEn,
          mahalluNameMl: data.mahalluNameMl,
          addressEn: data.addressEn,
          addressMl: data.addressMl,
          registrationNo: data.registrationNo,
          receiptBookSize: data.receiptBookSize,
          upiVpa: data.upiVpa,
          upiPayeeName: data.upiPayeeName,
          grievanceOfficerName: data.grievanceOfficerName,
          grievanceOfficerContact: data.grievanceOfficerContact,
          privacyPolicyVersion: data.privacyPolicyVersion,
          updatedByUserId: authResult.actor.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: organizationSettings.id,
          set: {
            mahalluNameEn: data.mahalluNameEn,
            mahalluNameMl: data.mahalluNameMl,
            addressEn: data.addressEn,
            addressMl: data.addressMl,
            registrationNo: data.registrationNo,
            receiptBookSize: data.receiptBookSize,
            upiVpa: data.upiVpa,
            upiPayeeName: data.upiPayeeName,
            grievanceOfficerName: data.grievanceOfficerName,
            grievanceOfficerContact: data.grievanceOfficerContact,
            privacyPolicyVersion: data.privacyPolicyVersion,
            updatedByUserId: authResult.actor.userId,
            updatedAt: now,
          },
        })
        .returning();

      const beforeState = existing
        ? {
            mahalluNameEn: existing.mahalluNameEn,
            mahalluNameMl: existing.mahalluNameMl,
            addressEn: existing.addressEn,
            addressMl: existing.addressMl,
            registrationNo: existing.registrationNo,
            receiptBookSize: existing.receiptBookSize,
            upiVpa: existing.upiVpa,
            upiPayeeName: existing.upiPayeeName,
            grievanceOfficerName: existing.grievanceOfficerName,
            grievanceOfficerContact: existing.grievanceOfficerContact,
            privacyPolicyVersion: existing.privacyPolicyVersion,
          }
        : null;

      const afterState = {
        mahalluNameEn: saved.mahalluNameEn,
        mahalluNameMl: saved.mahalluNameMl,
        addressEn: saved.addressEn,
        addressMl: saved.addressMl,
        registrationNo: saved.registrationNo,
        receiptBookSize: saved.receiptBookSize,
        upiVpa: saved.upiVpa,
        upiPayeeName: saved.upiPayeeName,
        grievanceOfficerName: saved.grievanceOfficerName,
        grievanceOfficerContact: saved.grievanceOfficerContact,
        privacyPolicyVersion: saved.privacyPolicyVersion,
      };

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "ORG_SETTINGS_UPDATED",
        entityType: "organization_settings",
        entityId: "1",
        beforeState,
        afterState,
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(toOrgSettingsDto(saved), authResult.requestId);
    });

    if (result.ok) {
      safeRevalidatePath("/settings/organization");
      safeRevalidatePath("/privacy");
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to save organization settings.",
      undefined,
      authResult.requestId,
    );
  }
}

const PRESIDENT_ONLY_ROLES: readonly Role[] = ["PRESIDENT_ADMIN"];

export async function updatePresidentSignatureAction(
  input: unknown,
): Promise<ActionResult<OrgSettingsDto>> {
  const authResult = await requireSession(PRESIDENT_ONLY_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = updatePresidentSignatureSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please check the signature image and signatory details.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const imgCheck = validateSignatureImageDataUrl(
    parsed.data.presidentSignatureDataUrl,
  );
  if (!imgCheck.valid) {
    return err(
      "VALIDATION_ERROR",
      imgCheck.reason,
      { presidentSignatureDataUrl: [imgCheck.reason] },
      authResult.requestId,
    );
  }

  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.id, 1))
        .limit(1);
      const existing = existingRows[0];

      const [saved] = await tx
        .insert(organizationSettings)
        .values({
          id: 1,
          mahalluNameEn:
            existing?.mahalluNameEn ??
            DEFAULT_ORGANIZATION_SETTINGS.mahalluNameEn,
          mahalluNameMl:
            existing?.mahalluNameMl ??
            DEFAULT_ORGANIZATION_SETTINGS.mahalluNameMl,
          addressEn:
            existing?.addressEn ?? DEFAULT_ORGANIZATION_SETTINGS.addressEn,
          addressMl:
            existing?.addressMl ?? DEFAULT_ORGANIZATION_SETTINGS.addressMl,
          receiptBookSize:
            existing?.receiptBookSize ??
            DEFAULT_ORGANIZATION_SETTINGS.receiptBookSize,
          grievanceOfficerName:
            existing?.grievanceOfficerName ??
            DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerName,
          grievanceOfficerContact:
            existing?.grievanceOfficerContact ??
            DEFAULT_ORGANIZATION_SETTINGS.grievanceOfficerContact,
          privacyPolicyVersion:
            existing?.privacyPolicyVersion ??
            DEFAULT_ORGANIZATION_SETTINGS.privacyPolicyVersion,
          presidentSignatureDataUrl: parsed.data.presidentSignatureDataUrl,
          presidentSignatoryName: parsed.data.presidentSignatoryName,
          presidentSignatoryTitle: parsed.data.presidentSignatoryTitle,
          presidentSignatureUpdatedAt: now,
          updatedByUserId: authResult.actor.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: organizationSettings.id,
          set: {
            presidentSignatureDataUrl: parsed.data.presidentSignatureDataUrl,
            presidentSignatoryName: parsed.data.presidentSignatoryName,
            presidentSignatoryTitle: parsed.data.presidentSignatoryTitle,
            presidentSignatureUpdatedAt: now,
            updatedByUserId: authResult.actor.userId,
            updatedAt: now,
          },
        })
        .returning();

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "PRESIDENT_SIGNATURE_UPDATED",
        entityType: "organization_settings",
        entityId: "1",
        beforeState: existing
          ? {
              hasSignature: Boolean(existing.presidentSignatureDataUrl),
              signatoryName: existing.presidentSignatoryName,
              signatoryTitle: existing.presidentSignatoryTitle,
            }
          : null,
        afterState: {
          hasSignature: true,
          mime: imgCheck.mime,
          byteLength: imgCheck.byteLength,
          signatoryName: saved.presidentSignatoryName,
          signatoryTitle: saved.presidentSignatoryTitle,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(toOrgSettingsDto(saved), authResult.requestId);
    });

    if (result.ok) {
      safeRevalidatePath("/settings/security");
      safeRevalidatePath("/settings/organization");
      safeRevalidatePath("/collections");
      safeRevalidatePath("/reports");
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to save digital signature.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function removePresidentSignatureAction(): Promise<
  ActionResult<OrgSettingsDto>
> {
  const authResult = await requireSession(PRESIDENT_ONLY_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.id, 1))
        .limit(1);
      const existing = existingRows[0];

      if (!existing) {
        return ok(toOrgSettingsDto(undefined), authResult.requestId);
      }

      const [saved] = await tx
        .update(organizationSettings)
        .set({
          presidentSignatureDataUrl: null,
          presidentSignatureUpdatedAt: now,
          updatedByUserId: authResult.actor.userId,
          updatedAt: now,
        })
        .where(eq(organizationSettings.id, 1))
        .returning();

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "PRESIDENT_SIGNATURE_UPDATED",
        entityType: "organization_settings",
        entityId: "1",
        beforeState: {
          hasSignature: Boolean(existing.presidentSignatureDataUrl),
          signatoryName: existing.presidentSignatoryName,
          signatoryTitle: existing.presidentSignatoryTitle,
        },
        afterState: {
          hasSignature: false,
          signatoryName: saved.presidentSignatoryName,
          signatoryTitle: saved.presidentSignatoryTitle,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(toOrgSettingsDto(saved), authResult.requestId);
    });

    if (result.ok) {
      safeRevalidatePath("/settings/security");
      safeRevalidatePath("/settings/organization");
      safeRevalidatePath("/collections");
      safeRevalidatePath("/reports");
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to remove digital signature.",
      undefined,
      authResult.requestId,
    );
  }
}
