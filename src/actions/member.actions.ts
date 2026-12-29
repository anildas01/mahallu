"use server";

import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  fundCategories,
  households,
  memberConsents,
  memberFeeSchedules,
  members,
  organizationSettings,
  receiptAllocations,
  receipts,
  users,
  type ConsentPurpose,
  type MemberStatus,
} from "@/db/schema";
import { getCurrentIstYearMonth, rupeesToPaise } from "@/lib/dates";
import {
  ARCHIVE_MEMBER_STATUSES,
  anonymizeMemberPiiSchema,
  archiveMemberSchema,
  createHouseholdAndMemberSchema,
  getFirstOfMonthDate,
  getLastDayOfPreviousMonth,
  getMemberLedgerSchema,
  listMembersSchema,
  maskPhoneE164,
  updateMemberConsentSchema,
  updateMemberSchema,
  type HouseholdOptionDto,
  type ListMembersResultDto,
  type MemberConsentDto,
  type MemberFeeScheduleDto,
  type MemberLedgerDto,
  type MemberLedgerMonthDto,
  type MemberLedgerMonthStatus,
  type MemberListItemDto,
  type MemberOtherDonationDto,
  type MemberReceiptAllocationDto,
  type MemberReceiptDto,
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

const MEMBER_WRITE_ROLES: readonly Role[] = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
];
const MEMBER_ARCHIVE_ROLES: readonly Role[] = ["PRESIDENT_ADMIN", "SECRETARY"];
const MEMBER_ANONYMIZE_ROLES: readonly Role[] = ["PRESIDENT_ADMIN"];

const ARCHIVE_STATUS_SET = new Set<string>(ARCHIVE_MEMBER_STATUSES);

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Revalidation is a no-op outside Next.js request lifecycle (e.g., Vitest).
  }
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return toIsoString(value);
}

function getPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause;
  if (cause && typeof cause.code === "string") {
    return cause.code;
  }
  return null;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

function toMonthIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

function fromMonthIndex(index: number): {
  year: number;
  month: number;
  monthStart: string;
} {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  return {
    year,
    month,
    monthStart: `${yyyy}-${mm}-01`,
  };
}

function resolveScheduledMonthlyPaise(
  monthStart: string,
  schedulesAsc: readonly {
    effectiveFrom: string;
    effectiveTo: string | null;
    monthlyAmountPaise: bigint;
  }[],
  snapshotFallbackPaise: bigint | null,
  currentMonthlyPaise: bigint,
): bigint {
  let matched: bigint | null = null;
  for (const sched of schedulesAsc) {
    if (
      sched.effectiveFrom <= monthStart &&
      (sched.effectiveTo === null || sched.effectiveTo >= monthStart)
    ) {
      matched = sched.monthlyAmountPaise;
    }
  }

  if (matched !== null) {
    return matched;
  }

  if (snapshotFallbackPaise !== null && snapshotFallbackPaise > 0n) {
    return snapshotFallbackPaise;
  }

  if (schedulesAsc.length > 0) {
    if (monthStart < schedulesAsc[0].effectiveFrom) {
      return schedulesAsc[0].monthlyAmountPaise;
    }
    return schedulesAsc[schedulesAsc.length - 1].monthlyAmountPaise;
  }

  return currentMonthlyPaise;
}

export async function listHouseholdsForSelectAction(): Promise<
  ActionResult<HouseholdOptionDto[]>
> {
  const authResult = await requireSession(MEMBER_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  try {
    const rows = await db
      .select({
        id: households.id,
        wardNo: households.wardNo,
        houseNo: households.houseNo,
        houseNameEn: households.houseNameEn,
        houseNameMl: households.houseNameMl,
      })
      .from(households)
      .where(eq(households.isArchived, false))
      .orderBy(
        asc(households.wardNo),
        asc(households.houseNo),
        asc(households.houseNameEn),
      )
      .limit(200);

    return ok(rows, authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load households list.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function createHouseholdAndMemberAction(
  input: unknown,
): Promise<
  ActionResult<{
    memberId: number;
    householdId: number;
    memberCode: string | null;
    nameEn: string;
    nameMl: string | null;
    phoneMasked: string | null;
    currentMonthlyPaise: number;
    initialEffectiveFrom: string;
    status: MemberStatus;
    consentsGranted: ConsentPurpose[];
  }>
> {
  const authResult = await requireSession(MEMBER_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = createHouseholdAndMemberSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted household and member fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const monthlyPaise = rupeesToPaise(data.monthlyRupees);
  const initialEffectiveFrom = getFirstOfMonthDate(data.joinedDate);
  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      let householdId: number;
      let householdCreated = false;

      if (data.existingHouseholdId !== null) {
        const existingHouseholds = await tx
          .select({ id: households.id })
          .from(households)
          .where(eq(households.id, data.existingHouseholdId))
          .limit(1);

        if (!existingHouseholds[0]) {
          return err(
            "NOT_FOUND",
            "Selected household was not found.",
            {
              existingHouseholdId: [
                "Selected household does not exist.",
              ],
            },
            authResult.requestId,
          );
        }
        householdId = existingHouseholds[0].id;
      } else {
        const [insertedHousehold] = await tx
          .insert(households)
          .values({
            wardNo: data.wardNo,
            houseNo: data.houseNo,
            houseNameEn: data.houseNameEn!,
            houseNameMl: data.houseNameMl,
            address: data.address,
            isArchived: false,
            createdBy: authResult.actor.userId,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: households.id });

        householdId = insertedHousehold.id;
        householdCreated = true;
      }

      if (data.memberCode) {
        const codeCollision = await tx
          .select({ id: members.id })
          .from(members)
          .where(eq(members.memberCode, data.memberCode))
          .limit(1);

        if (codeCollision[0]) {
          return err(
            "CONFLICT",
            "That member code is already assigned to another member.",
            { memberCode: ["Member code is already in use."] },
            authResult.requestId,
          );
        }
      }

      const [insertedMember] = await tx
        .insert(members)
        .values({
          householdId,
          memberCode: data.memberCode,
          nameEn: data.nameEn,
          nameMl: data.nameMl,
          phoneE164: data.phoneE164,
          isHeadOfHousehold: data.isHeadOfHousehold,
          isAdultAttested: true,
          currentMonthlyPaise: monthlyPaise,
          status: "ACTIVE",
          joinedDate: data.joinedDate,
          createdBy: authResult.actor.userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(memberFeeSchedules).values({
        memberId: insertedMember.id,
        monthlyAmountPaise: monthlyPaise,
        effectiveFrom: initialEffectiveFrom,
        effectiveTo: null,
        createdBy: authResult.actor.userId,
        createdAt: now,
      });

      const settingsRows = await tx
        .select({
          privacyPolicyVersion: organizationSettings.privacyPolicyVersion,
        })
        .from(organizationSettings)
        .where(eq(organizationSettings.id, 1))
        .limit(1);

      const policyVersion = settingsRows[0]?.privacyPolicyVersion ?? "1.0";

      await tx.insert(memberConsents).values(
        data.consents.map((purpose) => ({
          memberId: insertedMember.id,
          purpose,
          policyVersion,
          channel: data.consentChannel,
          grantedAt: now,
          grantedByUserId: authResult.actor.userId,
        })),
      );

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "MEMBER_CREATED",
        entityType: "member",
        entityId: String(insertedMember.id),
        beforeState: null,
        afterState: {
          memberId: insertedMember.id,
          householdId,
          householdCreated,
          memberCode: insertedMember.memberCode,
          nameEn: insertedMember.nameEn,
          phoneMasked: maskPhoneE164(insertedMember.phoneE164),
          isHeadOfHousehold: insertedMember.isHeadOfHousehold,
          isAdultAttested: true,
          currentMonthlyPaise: Number(monthlyPaise),
          initialEffectiveFrom,
          joinedDate: insertedMember.joinedDate,
          status: insertedMember.status,
          consents: data.consents,
          consentChannel: data.consentChannel,
          policyVersion,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          memberId: insertedMember.id,
          householdId,
          memberCode: insertedMember.memberCode,
          nameEn: insertedMember.nameEn,
          nameMl: insertedMember.nameMl,
          phoneMasked: maskPhoneE164(insertedMember.phoneE164),
          currentMonthlyPaise: Number(insertedMember.currentMonthlyPaise),
          initialEffectiveFrom,
          status: insertedMember.status,
          consentsGranted: data.consents,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/members");
    }

    return result;
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return err(
        "CONFLICT",
        "A member with that member code already exists.",
        { memberCode: ["Member code is already in use."] },
        authResult.requestId,
      );
    }
    if (getPgErrorCode(error) === "23514") {
      return err(
        "VALIDATION_ERROR",
        "Member record violated a data validation rule.",
        undefined,
        authResult.requestId,
      );
    }

    return err(
      "INTERNAL_ERROR",
      "Unable to create household and member.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function updateMemberAction(
  input: unknown,
): Promise<
  ActionResult<{
    memberId: number;
    nameEn: string;
    nameMl: string | null;
    phoneMasked: string | null;
    status: MemberStatus;
    currentMonthlyPaise: number;
    feeChanged: boolean;
    feeEffectiveFrom: string | null;
  }>
> {
  const authResult = await requireSession(MEMBER_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = updateMemberSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted member fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      // Lock the member row FOR UPDATE to serialize concurrent fee-schedule edits.
      const existingRows = await tx
        .select()
        .from(members)
        .where(eq(members.id, data.memberId))
        .for("update");

      const existing = existingRows[0];
      if (!existing) {
        return err(
          "NOT_FOUND",
          "Member record not found.",
          undefined,
          authResult.requestId,
        );
      }

      if (existing.anonymizedAt !== null) {
        return err(
          "CONFLICT",
          "Cannot edit a member whose PII has been anonymized under DPDP Act Section 12.",
          undefined,
          authResult.requestId,
        );
      }

      // Guard RBAC: Treasurers cannot soft-archive via updateMemberAction.
      if (
        data.status !== undefined &&
        data.status !== existing.status &&
        ARCHIVE_STATUS_SET.has(data.status) &&
        !MEMBER_ARCHIVE_ROLES.includes(authResult.actor.role)
      ) {
        return err(
          "FORBIDDEN",
          "Only President / Admin or Secretary can archive or deactivate a member.",
          undefined,
          authResult.requestId,
        );
      }

      if (
        data.memberCode !== undefined &&
        data.memberCode !== null &&
        data.memberCode !== existing.memberCode
      ) {
        const collision = await tx
          .select({ id: members.id })
          .from(members)
          .where(
            and(
              eq(members.memberCode, data.memberCode),
              ne(members.id, existing.id),
            ),
          )
          .limit(1);

        if (collision[0]) {
          return err(
            "CONFLICT",
            "That member code is already assigned to another member.",
            { memberCode: ["Member code is already in use."] },
            authResult.requestId,
          );
        }
      }

      const nextMonthlyPaise =
        data.newMonthlyRupees !== undefined
          ? rupeesToPaise(data.newMonthlyRupees)
          : existing.currentMonthlyPaise;
      const feeChanged = nextMonthlyPaise !== existing.currentMonthlyPaise;

      let closedPriorScheduleTo: string | null = null;
      let priorScheduleEffectiveFrom: string | null = null;

      if (feeChanged) {
        if (!data.feeEffectiveFrom) {
          return err(
            "VALIDATION_ERROR",
            "Effective from date (1st of month, YYYY-MM-01) is required when changing monthly vari.",
            {
              feeEffectiveFrom: [
                "Select the 1st of the month (YYYY-MM-01) from which the new monthly vari takes effect.",
              ],
            },
            authResult.requestId,
          );
        }

        const existingSchedules = await tx
          .select()
          .from(memberFeeSchedules)
          .where(eq(memberFeeSchedules.memberId, existing.id))
          .orderBy(desc(memberFeeSchedules.effectiveFrom));

        const latestSchedule = existingSchedules[0];
        if (latestSchedule) {
          priorScheduleEffectiveFrom = latestSchedule.effectiveFrom;
          if (data.feeEffectiveFrom <= latestSchedule.effectiveFrom) {
            return err(
              "CONFLICT",
              `New fee effective date (${data.feeEffectiveFrom}) must be strictly after the latest schedule start date (${latestSchedule.effectiveFrom}).`,
              {
                feeEffectiveFrom: [
                  `Must be strictly after ${latestSchedule.effectiveFrom}.`,
                ],
              },
              authResult.requestId,
            );
          }

          closedPriorScheduleTo = getLastDayOfPreviousMonth(
            data.feeEffectiveFrom,
          );

          // Close ONLY the open prior schedule's effective_to — never mutate historical rates or receipts.
          await tx
            .update(memberFeeSchedules)
            .set({ effectiveTo: closedPriorScheduleTo })
            .where(
              and(
                eq(memberFeeSchedules.id, latestSchedule.id),
                isNull(memberFeeSchedules.effectiveTo),
              ),
            );
        }

        await tx.insert(memberFeeSchedules).values({
          memberId: existing.id,
          monthlyAmountPaise: nextMonthlyPaise,
          effectiveFrom: data.feeEffectiveFrom,
          effectiveTo: null,
          createdBy: authResult.actor.userId,
          createdAt: now,
        });
      }

      // Optionally update household details if explicitly provided
      const hasHouseholdUpdates =
        data.wardNo !== undefined ||
        data.houseNo !== undefined ||
        data.houseNameEn !== undefined ||
        data.houseNameMl !== undefined ||
        data.address !== undefined;

      if (hasHouseholdUpdates) {
        const householdPatch: Partial<typeof households.$inferInsert> = {
          updatedAt: now,
        };
        if (data.wardNo !== undefined) householdPatch.wardNo = data.wardNo;
        if (data.houseNo !== undefined) householdPatch.houseNo = data.houseNo;
        if (data.houseNameEn !== undefined)
          householdPatch.houseNameEn = data.houseNameEn;
        if (data.houseNameMl !== undefined)
          householdPatch.houseNameMl = data.houseNameMl;
        if (data.address !== undefined) householdPatch.address = data.address;

        await tx
          .update(households)
          .set(householdPatch)
          .where(eq(households.id, existing.householdId));
      }

      const nextStatus: MemberStatus = data.status ?? existing.status;
      const nextNameMl =
        data.nameMl !== undefined ? data.nameMl : existing.nameMl;
      const nextPhoneE164 =
        data.phoneE164 !== undefined ? data.phoneE164 : existing.phoneE164;
      const nextMemberCode =
        data.memberCode !== undefined ? data.memberCode : existing.memberCode;
      const nextIsHead =
        data.isHeadOfHousehold ?? existing.isHeadOfHousehold;

      let nextArchivedAt = existing.archivedAt;
      let nextArchivedBy = existing.archivedBy;
      if (nextStatus === "ACTIVE" && existing.status !== "ACTIVE") {
        nextArchivedAt = null;
        nextArchivedBy = null;
      } else if (
        ARCHIVE_STATUS_SET.has(nextStatus) &&
        existing.status === "ACTIVE"
      ) {
        nextArchivedAt = now;
        nextArchivedBy = authResult.actor.userId;
      }

      await tx
        .update(members)
        .set({
          nameEn: data.nameEn,
          nameMl: nextNameMl,
          phoneE164: nextPhoneE164,
          memberCode: nextMemberCode,
          isHeadOfHousehold: nextIsHead,
          status: nextStatus,
          currentMonthlyPaise: nextMonthlyPaise,
          archivedAt: nextArchivedAt,
          archivedBy: nextArchivedBy,
          updatedAt: now,
        })
        .where(eq(members.id, existing.id));

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "MEMBER_UPDATED",
        entityType: "member",
        entityId: String(existing.id),
        beforeState: {
          nameEn: existing.nameEn,
          nameMl: existing.nameMl,
          phoneMasked: maskPhoneE164(existing.phoneE164),
          memberCode: existing.memberCode,
          isHeadOfHousehold: existing.isHeadOfHousehold,
          status: existing.status,
          currentMonthlyPaise: Number(existing.currentMonthlyPaise),
        },
        afterState: {
          nameEn: data.nameEn,
          nameMl: nextNameMl,
          phoneMasked: maskPhoneE164(nextPhoneE164),
          memberCode: nextMemberCode,
          isHeadOfHousehold: nextIsHead,
          status: nextStatus,
          currentMonthlyPaise: Number(nextMonthlyPaise),
        },
        requestId: authResult.requestId,
        ipHash,
      });

      if (feeChanged && data.feeEffectiveFrom) {
        await insertAuditLog(tx, {
          actorUserId: authResult.actor.userId,
          actorRole: authResult.actor.role,
          action: "MEMBER_FEE_CHANGED",
          entityType: "member",
          entityId: String(existing.id),
          beforeState: {
            monthlyAmountPaise: Number(existing.currentMonthlyPaise),
            priorEffectiveFrom: priorScheduleEffectiveFrom,
          },
          afterState: {
            monthlyAmountPaise: Number(nextMonthlyPaise),
            effectiveFrom: data.feeEffectiveFrom,
            priorEffectiveTo: closedPriorScheduleTo,
          },
          requestId: authResult.requestId,
          ipHash,
        });
      }

      return ok(
        {
          memberId: existing.id,
          nameEn: data.nameEn,
          nameMl: nextNameMl,
          phoneMasked: maskPhoneE164(nextPhoneE164),
          status: nextStatus,
          currentMonthlyPaise: Number(nextMonthlyPaise),
          feeChanged,
          feeEffectiveFrom: feeChanged ? (data.feeEffectiveFrom ?? null) : null,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/members");
      safeRevalidatePath(`/members/${data.memberId}`);
    }

    return result;
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return err(
        "CONFLICT",
        "Conflicting member code or fee schedule effective date.",
        undefined,
        authResult.requestId,
      );
    }

    return err(
      "INTERNAL_ERROR",
      "Unable to update member details.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function archiveMemberAction(
  input: unknown,
): Promise<
  ActionResult<{
    memberId: number;
    status: MemberStatus;
    archivedAt: string;
    archivedBy: string;
  }>
> {
  const authResult = await requireSession(MEMBER_ARCHIVE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = archiveMemberSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please provide a valid archive status and reason (at least 5 characters).",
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
        .from(members)
        .where(eq(members.id, data.memberId))
        .for("update");

      const existing = existingRows[0];
      if (!existing) {
        return err(
          "NOT_FOUND",
          "Member record not found.",
          undefined,
          authResult.requestId,
        );
      }

      // Soft-archive ONLY — zero hard deletes of member or payment records.
      await tx
        .update(members)
        .set({
          status: data.status,
          archivedAt: now,
          archivedBy: authResult.actor.userId,
          updatedAt: now,
        })
        .where(eq(members.id, existing.id));

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "MEMBER_ARCHIVED",
        entityType: "member",
        entityId: String(existing.id),
        beforeState: {
          status: existing.status,
          archivedAt: toIsoOrNull(existing.archivedAt),
          archivedBy: existing.archivedBy,
        },
        afterState: {
          status: data.status,
          archivedAt: now.toISOString(),
          archivedBy: authResult.actor.userId,
          reason: data.reason,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          memberId: existing.id,
          status: data.status as MemberStatus,
          archivedAt: now.toISOString(),
          archivedBy: authResult.actor.userId,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/members");
      safeRevalidatePath(`/members/${data.memberId}`);
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to archive member.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function listMembersAction(
  input: unknown = {},
): Promise<ActionResult<ListMembersResultDto>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = listMembersSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid member directory query parameters.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const { page, pageSize, query, wardNo, status } = parsed.data;
  const offset = (page - 1) * pageSize;

  try {
    const conditions: SQL[] = [];

    if (status) {
      conditions.push(eq(members.status, status));
    }

    if (wardNo) {
      conditions.push(eq(households.wardNo, wardNo));
    }

    if (query) {
      const pattern = `%${escapeLikePattern(query)}%`;
      const searchClauses: SQL[] = [
        ilike(members.nameEn, pattern),
        ilike(members.nameMl, pattern),
        ilike(members.phoneE164, pattern),
        ilike(households.houseNameEn, pattern),
        ilike(households.houseNameMl, pattern),
        ilike(members.memberCode, pattern),
      ];

      const compactDigits = query.replace(/[\s\-()+]/g, "");
      if (compactDigits.length >= 3 && /^\d+$/.test(compactDigits)) {
        searchClauses.push(
          ilike(members.phoneE164, `%${escapeLikePattern(compactDigits)}%`),
        );
      }

      const searchOr = or(...searchClauses);
      if (searchOr) {
        conditions.push(searchOr);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, itemRows, wardRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(members)
        .innerJoin(households, eq(members.householdId, households.id))
        .where(whereClause),
      db
        .select({
          id: members.id,
          householdId: members.householdId,
          memberCode: members.memberCode,
          nameEn: members.nameEn,
          nameMl: members.nameMl,
          phoneE164: members.phoneE164,
          isHeadOfHousehold: members.isHeadOfHousehold,
          currentMonthlyPaise: members.currentMonthlyPaise,
          status: members.status,
          joinedDate: members.joinedDate,
          anonymizedAt: members.anonymizedAt,
          wardNo: households.wardNo,
          houseNo: households.houseNo,
          houseNameEn: households.houseNameEn,
          houseNameMl: households.houseNameMl,
        })
        .from(members)
        .innerJoin(households, eq(members.householdId, households.id))
        .where(whereClause)
        .orderBy(asc(members.nameEn), asc(members.id))
        .limit(pageSize)
        .offset(offset),
      db
        .selectDistinct({ wardNo: households.wardNo })
        .from(households)
        .where(
          sql`${households.wardNo} IS NOT NULL AND length(trim(${households.wardNo})) > 0`,
        )
        .orderBy(asc(households.wardNo)),
    ]);

    const totalCount = Number(countRows[0]?.count ?? 0);
    const totalPages =
      totalCount === 0 ? 0 : Math.ceil(totalCount / pageSize);

    // Strictly mask phone numbers in bulk list responses (DPDP minimization).
    const items: MemberListItemDto[] = itemRows.map((row) => ({
      id: row.id,
      householdId: row.householdId,
      memberCode: row.memberCode ?? null,
      nameEn: row.nameEn,
      nameMl: row.nameMl ?? null,
      phoneMasked: maskPhoneE164(row.phoneE164),
      isHeadOfHousehold: row.isHeadOfHousehold,
      currentMonthlyPaise: Number(row.currentMonthlyPaise),
      status: row.status,
      joinedDate: row.joinedDate,
      anonymizedAt: toIsoOrNull(row.anonymizedAt),
      wardNo: row.wardNo ?? null,
      houseNo: row.houseNo ?? null,
      houseNameEn: row.houseNameEn,
      houseNameMl: row.houseNameMl ?? null,
    }));

    const wards = wardRows
      .map((r) => r.wardNo?.trim())
      .filter((w): w is string => Boolean(w));

    return ok(
      {
        items,
        totalCount,
        page,
        pageSize,
        totalPages,
        wards,
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load members directory.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function getMemberLedgerAction(
  input: unknown,
): Promise<ActionResult<MemberLedgerDto>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = getMemberLedgerSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "A valid member ID is required.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const { memberId } = parsed.data;

  try {
    const memberRows = await db
      .select({
        member: members,
        household: households,
      })
      .from(members)
      .innerJoin(households, eq(members.householdId, households.id))
      .where(eq(members.id, memberId))
      .limit(1);

    const record = memberRows[0];
    if (!record) {
      return err(
        "NOT_FOUND",
        "Member record not found.",
        undefined,
        authResult.requestId,
      );
    }

    const [scheduleRows, consentRows, receiptRows, allocationRows] =
      await Promise.all([
        db
          .select()
          .from(memberFeeSchedules)
          .where(eq(memberFeeSchedules.memberId, memberId))
          .orderBy(asc(memberFeeSchedules.effectiveFrom)),
        db
          .select()
          .from(memberConsents)
          .where(eq(memberConsents.memberId, memberId))
          .orderBy(desc(memberConsents.grantedAt), desc(memberConsents.id)),
        db
          .select({
            id: receipts.id,
            receiptNo: receipts.receiptNo,
            bookNo: receipts.bookNo,
            pageNo: receipts.pageNo,
            totalAmountPaise: receipts.totalAmountPaise,
            paymentMethod: receipts.paymentMethod,
            utrReference: receipts.utrReference,
            paidDate: receipts.paidDate,
            status: receipts.status,
            remarks: receipts.remarks,
            collectedBy: receipts.collectedBy,
            voidedAt: receipts.voidedAt,
            voidedBy: receipts.voidedBy,
            voidReason: receipts.voidReason,
          })
          .from(receipts)
          .where(eq(receipts.memberId, memberId))
          .orderBy(desc(receipts.paidDate), desc(receipts.id)),
        db
          .select({
            id: receiptAllocations.id,
            receiptId: receiptAllocations.receiptId,
            fundCategoryId: receiptAllocations.fundCategoryId,
            fundCode: fundCategories.code,
            fundNameEn: fundCategories.nameEn,
            fundNameMl: fundCategories.nameMl,
            billingYear: receiptAllocations.billingYear,
            billingMonth: receiptAllocations.billingMonth,
            amountDueSnapshotPaise: receiptAllocations.amountDueSnapshotPaise,
            allocatedPaise: receiptAllocations.allocatedPaise,
            receiptStatus: receipts.status,
            receiptNo: receipts.receiptNo,
            paidDate: receipts.paidDate,
            paymentMethod: receipts.paymentMethod,
          })
          .from(receiptAllocations)
          .innerJoin(
            fundCategories,
            eq(receiptAllocations.fundCategoryId, fundCategories.id),
          )
          .innerJoin(receipts, eq(receiptAllocations.receiptId, receipts.id))
          .where(eq(receiptAllocations.memberId, memberId))
          .orderBy(desc(receipts.paidDate), asc(receiptAllocations.id)),
      ]);

    // Resolve collector and voidedBy officer names in a single query
    const actorIds = new Set<string>();
    for (const r of receiptRows) {
      actorIds.add(r.collectedBy);
      if (r.voidedBy) {
        actorIds.add(r.voidedBy);
      }
    }

    const userNameById = new Map<string, string>();
    if (actorIds.size > 0) {
      const officerRows = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, Array.from(actorIds)));
      for (const u of officerRows) {
        userNameById.set(u.id, u.name);
      }
    }

    // Group allocations by receiptId and compute bigint financial aggregates
    const allocationsByReceiptId = new Map<
      number,
      MemberReceiptAllocationDto[]
    >();
    const postedVariPaidByMonth = new Map<number, bigint>();
    const postedVariSnapshotByMonth = new Map<number, bigint>();
    const otherFundDonations: MemberOtherDonationDto[] = [];

    let earliestPostedVariIdx: number | null = null;
    let latestPostedVariIdx: number | null = null;
    let totalVariPaidPaise = 0n;
    let totalOtherFundsPaidPaise = 0n;

    for (const alloc of allocationRows) {
      const dto: MemberReceiptAllocationDto = {
        id: alloc.id,
        receiptId: alloc.receiptId,
        fundCategoryId: alloc.fundCategoryId,
        fundCode: alloc.fundCode,
        fundNameEn: alloc.fundNameEn,
        fundNameMl: alloc.fundNameMl,
        billingYear: alloc.billingYear ?? null,
        billingMonth: alloc.billingMonth ?? null,
        amountDueSnapshotPaise:
          alloc.amountDueSnapshotPaise !== null
            ? Number(alloc.amountDueSnapshotPaise)
            : null,
        allocatedPaise: Number(alloc.allocatedPaise),
      };

      const list = allocationsByReceiptId.get(alloc.receiptId) ?? [];
      list.push(dto);
      allocationsByReceiptId.set(alloc.receiptId, list);

      if (alloc.fundCode !== "MONTHLY_VARI") {
        otherFundDonations.push({
          allocationId: alloc.id,
          receiptId: alloc.receiptId,
          receiptNo: alloc.receiptNo ?? null,
          paidDate: alloc.paidDate,
          paymentMethod: alloc.paymentMethod,
          receiptStatus: alloc.receiptStatus,
          fundCode: alloc.fundCode,
          fundNameEn: alloc.fundNameEn,
          fundNameMl: alloc.fundNameMl,
          allocatedPaise: Number(alloc.allocatedPaise),
        });
      }

      if (alloc.receiptStatus === "POSTED") {
        if (alloc.fundCode === "MONTHLY_VARI") {
          totalVariPaidPaise += alloc.allocatedPaise;
          if (alloc.billingYear !== null && alloc.billingMonth !== null) {
            const mIdx = toMonthIndex(alloc.billingYear, alloc.billingMonth);
            const prev = postedVariPaidByMonth.get(mIdx) ?? 0n;
            postedVariPaidByMonth.set(mIdx, prev + alloc.allocatedPaise);

            if (
              alloc.amountDueSnapshotPaise !== null &&
              !postedVariSnapshotByMonth.has(mIdx)
            ) {
              postedVariSnapshotByMonth.set(
                mIdx,
                alloc.amountDueSnapshotPaise,
              );
            }

            if (
              earliestPostedVariIdx === null ||
              mIdx < earliestPostedVariIdx
            ) {
              earliestPostedVariIdx = mIdx;
            }
            if (latestPostedVariIdx === null || mIdx > latestPostedVariIdx) {
              latestPostedVariIdx = mIdx;
            }
          }
        } else {
          totalOtherFundsPaidPaise += alloc.allocatedPaise;
        }
      }
    }

    // Build Monthly Vari timeline from MIN(date_trunc('month', joinedDate), earliestPostedVariMonth)
    // through MAX(accrualCutoff, latestPostedVariMonth) so advance payments NEVER disappear
    // and inactive/archived members stop accruing new monthly dues after archivedAt.
    const currentIst = getCurrentIstYearMonth();
    const currentIdx = toMonthIndex(currentIst.year, currentIst.month);
    const archivedCutoffIdx =
      record.member.status !== "ACTIVE" && record.member.archivedAt
        ? (() => {
            const ym = getCurrentIstYearMonth(new Date(record.member.archivedAt));
            return Math.min(currentIdx, toMonthIndex(ym.year, ym.month));
          })()
        : currentIdx;

    const [joinedYearStr, joinedMonthStr] =
      record.member.joinedDate.split("-");
    const joinedIdx = toMonthIndex(
      Number(joinedYearStr),
      Number(joinedMonthStr),
    );

    const startIdx =
      earliestPostedVariIdx !== null
        ? Math.min(joinedIdx, earliestPostedVariIdx)
        : joinedIdx;
    const endIdx = Math.max(
      archivedCutoffIdx,
      joinedIdx,
      latestPostedVariIdx ?? archivedCutoffIdx,
    );

    const monthlyTimeline: MemberLedgerMonthDto[] = [];
    let totalPendingVariPaise = 0n;
    let totalAdvanceVariPaise = 0n;

    for (let idx = startIdx; idx <= endIdx; idx += 1) {
      const { year, month, monthStart } = fromMonthIndex(idx);
      const isFutureMonth = idx > currentIdx;
      const isPostArchiveUnpaid = idx > archivedCutoffIdx;
      const paidPaise = postedVariPaidByMonth.get(idx) ?? 0n;

      if (isPostArchiveUnpaid && paidPaise === 0n) {
        continue;
      }

      const duePaise = resolveScheduledMonthlyPaise(
        monthStart,
        scheduleRows,
        postedVariSnapshotByMonth.get(idx) ?? null,
        record.member.currentMonthlyPaise,
      );
      const pendingPaise =
        !isFutureMonth && !isPostArchiveUnpaid && duePaise > paidPaise
          ? duePaise - paidPaise
          : 0n;

      let status: MemberLedgerMonthStatus;
      if (isFutureMonth) {
        status = paidPaise > 0n ? "ADVANCE" : "PENDING";
        totalAdvanceVariPaise += paidPaise;
      } else if (paidPaise >= duePaise) {
        status = "PAID";
      } else if (paidPaise > 0n) {
        status = "PARTIAL";
      } else {
        status = "PENDING";
      }

      totalPendingVariPaise += pendingPaise;

      monthlyTimeline.push({
        year,
        month,
        monthStart,
        duePaise: Number(duePaise),
        paidPaise: Number(paidPaise),
        pendingPaise: Number(pendingPaise),
        status,
        isFutureMonth,
      });
    }

    const totalPaidAllFundsPaise =
      totalVariPaidPaise + totalOtherFundsPaidPaise;

    const feeSchedulesDto: MemberFeeScheduleDto[] = scheduleRows.map((s) => ({
      id: s.id,
      monthlyAmountPaise: Number(s.monthlyAmountPaise),
      effectiveFrom: s.effectiveFrom,
      effectiveTo: s.effectiveTo ?? null,
      createdAt: toIsoString(s.createdAt),
    }));

    const consentsDto: MemberConsentDto[] = consentRows.map((c) => ({
      id: c.id,
      purpose: c.purpose,
      policyVersion: c.policyVersion,
      channel: c.channel,
      grantedAt: toIsoString(c.grantedAt),
      grantedByUserId: c.grantedByUserId,
      withdrawnAt: toIsoOrNull(c.withdrawnAt),
      withdrawnBy: c.withdrawnBy ?? null,
    }));

    const activeConsentSet = new Set<ConsentPurpose>();
    for (const c of consentRows) {
      if (c.withdrawnAt === null) {
        activeConsentSet.add(c.purpose);
      }
    }

    const receiptsDto: MemberReceiptDto[] = receiptRows.map((r) => ({
      id: r.id,
      receiptNo: r.receiptNo ?? null,
      bookNo: r.bookNo,
      pageNo: r.pageNo,
      totalAmountPaise: Number(r.totalAmountPaise),
      paymentMethod: r.paymentMethod,
      utrReference: r.utrReference ?? null,
      paidDate: r.paidDate,
      status: r.status,
      remarks: r.remarks ?? null,
      collectedByName: userNameById.get(r.collectedBy) ?? "Committee Officer",
      voidedAt: toIsoOrNull(r.voidedAt),
      voidedByName: r.voidedBy
        ? (userNameById.get(r.voidedBy) ?? "Committee Officer")
        : null,
      voidReason: r.voidReason ?? null,
      allocations: allocationsByReceiptId.get(r.id) ?? [],
    }));

    return ok(
      {
        member: {
          id: record.member.id,
          householdId: record.member.householdId,
          memberCode: record.member.memberCode ?? null,
          nameEn: record.member.nameEn,
          nameMl: record.member.nameMl ?? null,
          phoneE164: record.member.phoneE164 ?? null,
          phoneMasked: maskPhoneE164(record.member.phoneE164),
          isHeadOfHousehold: record.member.isHeadOfHousehold,
          isAdultAttested: record.member.isAdultAttested,
          currentMonthlyPaise: Number(record.member.currentMonthlyPaise),
          status: record.member.status,
          joinedDate: record.member.joinedDate,
          archivedAt: toIsoOrNull(record.member.archivedAt),
          archivedBy: record.member.archivedBy ?? null,
          anonymizedAt: toIsoOrNull(record.member.anonymizedAt),
          createdAt: toIsoString(record.member.createdAt),
          updatedAt: toIsoString(record.member.updatedAt),
        },
        household: {
          id: record.household.id,
          wardNo: record.household.wardNo ?? null,
          houseNo: record.household.houseNo ?? null,
          houseNameEn: record.household.houseNameEn,
          houseNameMl: record.household.houseNameMl ?? null,
          address: record.household.address ?? null,
        },
        feeSchedules: feeSchedulesDto,
        consents: consentsDto,
        activeConsentPurposes: Array.from(activeConsentSet),
        monthlyTimeline,
        receipts: receiptsDto,
        otherFundDonations,
        summary: {
          currentIstYear: currentIst.year,
          currentIstMonth: currentIst.month,
          totalVariPaidPaise: Number(totalVariPaidPaise),
          totalAdvanceVariPaise: Number(totalAdvanceVariPaise),
          totalOtherFundsPaidPaise: Number(totalOtherFundsPaidPaise),
          totalPaidAllFundsPaise: Number(totalPaidAllFundsPaise),
          totalPendingVariPaise: Number(totalPendingVariPaise),
        },
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load member ledger.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function updateMemberConsentAction(
  input: unknown,
): Promise<
  ActionResult<{
    memberId: number;
    purpose: ConsentPurpose;
    granted: boolean;
    changed: boolean;
    policyVersion: string | null;
  }>
> {
  const authResult = await requireSession(MEMBER_WRITE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = updateMemberConsentSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid consent update request.",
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
        .select({
          id: members.id,
          anonymizedAt: members.anonymizedAt,
        })
        .from(members)
        .where(eq(members.id, data.memberId))
        .for("update");

      const existing = existingRows[0];
      if (!existing) {
        return err(
          "NOT_FOUND",
          "Member record not found.",
          undefined,
          authResult.requestId,
        );
      }

      if (existing.anonymizedAt !== null) {
        return err(
          "CONFLICT",
          "Cannot modify consents for a member whose PII has been anonymized.",
          undefined,
          authResult.requestId,
        );
      }

      const activeConsents = await tx
        .select()
        .from(memberConsents)
        .where(
          and(
            eq(memberConsents.memberId, existing.id),
            eq(memberConsents.purpose, data.purpose),
            isNull(memberConsents.withdrawnAt),
          ),
        );

      if (data.granted) {
        if (activeConsents.length > 0) {
          return ok(
            {
              memberId: existing.id,
              purpose: data.purpose,
              granted: true,
              changed: false,
              policyVersion: activeConsents[0].policyVersion,
            },
            authResult.requestId,
          );
        }

        const settingsRows = await tx
          .select({
            privacyPolicyVersion: organizationSettings.privacyPolicyVersion,
          })
          .from(organizationSettings)
          .where(eq(organizationSettings.id, 1))
          .limit(1);
        const policyVersion = settingsRows[0]?.privacyPolicyVersion ?? "1.0";

        await tx.insert(memberConsents).values({
          memberId: existing.id,
          purpose: data.purpose,
          policyVersion,
          channel: data.channel,
          grantedAt: now,
          grantedByUserId: authResult.actor.userId,
        });

        await insertAuditLog(tx, {
          actorUserId: authResult.actor.userId,
          actorRole: authResult.actor.role,
          action: "MEMBER_CONSENT_UPDATED",
          entityType: "member",
          entityId: String(existing.id),
          beforeState: {
            purpose: data.purpose,
            granted: false,
          },
          afterState: {
            purpose: data.purpose,
            granted: true,
            channel: data.channel,
            policyVersion,
          },
          requestId: authResult.requestId,
          ipHash,
        });

        return ok(
          {
            memberId: existing.id,
            purpose: data.purpose,
            granted: true,
            changed: true,
            policyVersion,
          },
          authResult.requestId,
        );
      }

      // Withdraw active consent(s) for this purpose
      if (activeConsents.length === 0) {
        return ok(
          {
            memberId: existing.id,
            purpose: data.purpose,
            granted: false,
            changed: false,
            policyVersion: null,
          },
          authResult.requestId,
        );
      }

      await tx
        .update(memberConsents)
        .set({
          withdrawnAt: now,
          withdrawnBy: authResult.actor.userId,
        })
        .where(
          and(
            eq(memberConsents.memberId, existing.id),
            eq(memberConsents.purpose, data.purpose),
            isNull(memberConsents.withdrawnAt),
          ),
        );

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "MEMBER_CONSENT_UPDATED",
        entityType: "member",
        entityId: String(existing.id),
        beforeState: {
          purpose: data.purpose,
          granted: true,
          consentIds: activeConsents.map((c) => c.id),
        },
        afterState: {
          purpose: data.purpose,
          granted: false,
          withdrawnAt: now.toISOString(),
          withdrawnBy: authResult.actor.userId,
          reason: data.reason,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          memberId: existing.id,
          purpose: data.purpose,
          granted: false,
          changed: true,
          policyVersion: activeConsents[0].policyVersion,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath(`/members/${data.memberId}`);
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to update member consent.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function anonymizeMemberPiiAction(
  input: unknown,
): Promise<
  ActionResult<{
    memberId: number;
    nameEn: string;
    status: MemberStatus;
    anonymizedAt: string;
    withdrawnConsentsCount: number;
  }>
> {
  const authResult = await requireSession(MEMBER_ANONYMIZE_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = anonymizeMemberPiiSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please enter exact confirmation text and a detailed reason (at least 10 characters).",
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
        .from(members)
        .where(eq(members.id, data.memberId))
        .for("update");

      const existing = existingRows[0];
      if (!existing) {
        return err(
          "NOT_FOUND",
          "Member record not found.",
          undefined,
          authResult.requestId,
        );
      }

      if (existing.anonymizedAt !== null) {
        return err(
          "CONFLICT",
          "This member's personal data has already been anonymized.",
          undefined,
          authResult.requestId,
        );
      }

      const anonymizedName = `Archived Member #${existing.id}`;

      // DPDP Sec 12 pseudonymization: erase PII while preserving 100% of receipts & allocations.
      await tx
        .update(members)
        .set({
          nameEn: anonymizedName,
          nameMl: null,
          phoneE164: null,
          status: "ARCHIVED",
          anonymizedAt: now,
          archivedAt: existing.archivedAt ?? now,
          archivedBy: authResult.actor.userId,
          updatedAt: now,
        })
        .where(eq(members.id, existing.id));

      const withdrawnConsents = await tx
        .update(memberConsents)
        .set({
          withdrawnAt: now,
          withdrawnBy: authResult.actor.userId,
        })
        .where(
          and(
            eq(memberConsents.memberId, existing.id),
            isNull(memberConsents.withdrawnAt),
          ),
        )
        .returning({
          id: memberConsents.id,
          purpose: memberConsents.purpose,
        });

      // Redact raw PII from audit log state for DPDP minimization compliance.
      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "MEMBER_PII_ANONYMIZED",
        entityType: "member",
        entityId: String(existing.id),
        beforeState: {
          status: existing.status,
          hadNameMl: existing.nameMl !== null,
          hadPhone: existing.phoneE164 !== null,
          archivedAt: toIsoOrNull(existing.archivedAt),
          anonymizedAt: null,
        },
        afterState: {
          nameEn: anonymizedName,
          nameMl: null,
          phoneE164: null,
          status: "ARCHIVED",
          anonymizedAt: now.toISOString(),
          withdrawnConsentPurposes: withdrawnConsents.map((c) => c.purpose),
          reason: data.reason,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          memberId: existing.id,
          nameEn: anonymizedName,
          status: "ARCHIVED" as MemberStatus,
          anonymizedAt: now.toISOString(),
          withdrawnConsentsCount: withdrawnConsents.length,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/members");
      safeRevalidatePath(`/members/${data.memberId}`);
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to anonymize member PII.",
      undefined,
      authResult.requestId,
    );
  }
}
