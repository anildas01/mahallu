"use server";

import { and, desc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  households,
  members,
  receipts,
  type LedgerStatus,
  type MemberStatus,
  type PaymentMethod,
} from "@/db/schema";
import { maskPhoneE164 } from "@/lib/member-validation";
import { ALL_ROLES } from "@/lib/rbac";
import {
  err,
  formatZodFieldErrors,
  ok,
  type ActionResult,
} from "@/lib/result";
import { requireSession } from "@/lib/session";

const globalSearchSchema = z.object({
  query: z.string().trim().min(1, "Enter at least 1 character.").max(80),
});

export interface SearchHouseholdItem {
  id: number;
  houseNameEn: string;
  houseNameMl: string | null;
  wardNo: string | null;
  houseNo: string | null;
}

export interface SearchMemberItem {
  id: number;
  memberCode: string | null;
  nameEn: string;
  nameMl: string | null;
  houseNameEn: string;
  wardNo: string | null;
  status: MemberStatus;
  phoneMasked: string | null;
}

export interface SearchReceiptItem {
  id: number;
  receiptNo: number | null;
  memberNameEn: string;
  memberNameMl: string | null;
  totalAmountPaise: number;
  paymentMethod: PaymentMethod;
  paidDate: string;
  status: LedgerStatus;
  utrReference: string | null;
}

export interface GlobalSearchResult {
  households: SearchHouseholdItem[];
  members: SearchMemberItem[];
  receipts: SearchReceiptItem[];
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

function maskFallbackPhone(phone: string | null | undefined): string | null {
  if (!phone) {
    return null;
  }
  const masked = maskPhoneE164(phone);
  if (masked) {
    return masked;
  }
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? `+91•••••${digits.slice(-4)}` : null;
}

export async function globalSearchAction(
  input: unknown,
): Promise<ActionResult<GlobalSearchResult>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) return authResult;

  const parsed = globalSearchSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please enter a valid search term (1–80 characters).",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const { query } = parsed.data;
  const escaped = escapeLikePattern(query);
  const pattern = `%${escaped}%`;
  const numericOnly = /^#?\d+$/.test(query)
    ? Number(query.replace(/^#/, ""))
    : null;
  const safeReceiptNo =
    numericOnly !== null &&
    Number.isSafeInteger(numericOnly) &&
    numericOnly > 0
      ? numericOnly
      : null;

  try {
    const receiptSearchCondition =
      safeReceiptNo !== null
        ? or(
            eq(receipts.receiptNo, safeReceiptNo),
            ilike(members.nameEn, pattern),
            ilike(receipts.utrReference, pattern),
          )
        : or(
            ilike(members.nameEn, pattern),
            ilike(receipts.utrReference, pattern),
          );

    // RBAC guard: COLLECTOR must only ever see receipts they personally collected.
    const receiptWhereClause =
      authResult.actor.role === "COLLECTOR"
        ? and(
            eq(receipts.collectedBy, authResult.actor.userId),
            receiptSearchCondition,
          )
        : receiptSearchCondition;

    const [householdRows, memberRows, receiptRows] = await Promise.all([
      db
        .select({
          id: households.id,
          houseNameEn: households.houseNameEn,
          houseNameMl: households.houseNameMl,
          wardNo: households.wardNo,
          houseNo: households.houseNo,
        })
        .from(households)
        .where(
          and(
            eq(households.isArchived, false),
            or(
              ilike(households.houseNameEn, pattern),
              ilike(households.houseNameMl, pattern),
              ilike(households.wardNo, pattern),
              ilike(households.houseNo, pattern),
            ),
          ),
        )
        .orderBy(households.wardNo, households.houseNameEn)
        .limit(5),

      db
        .select({
          id: members.id,
          memberCode: members.memberCode,
          nameEn: members.nameEn,
          nameMl: members.nameMl,
          phoneE164: members.phoneE164,
          status: members.status,
          houseNameEn: households.houseNameEn,
          wardNo: households.wardNo,
        })
        .from(members)
        .innerJoin(households, eq(members.householdId, households.id))
        .where(
          or(
            ilike(members.nameEn, pattern),
            ilike(members.nameMl, pattern),
            ilike(members.memberCode, pattern),
            ilike(households.houseNameEn, pattern),
          ),
        )
        .orderBy(members.nameEn)
        .limit(6),

      db
        .select({
          id: receipts.id,
          receiptNo: receipts.receiptNo,
          memberNameEn: members.nameEn,
          memberNameMl: members.nameMl,
          totalAmountPaise: receipts.totalAmountPaise,
          paymentMethod: receipts.paymentMethod,
          paidDate: receipts.paidDate,
          status: receipts.status,
          utrReference: receipts.utrReference,
        })
        .from(receipts)
        .innerJoin(members, eq(receipts.memberId, members.id))
        .where(receiptWhereClause)
        .orderBy(desc(receipts.paidDate), desc(receipts.id))
        .limit(6),
    ]);

    return ok(
      {
        households: householdRows,
        members: memberRows.map((m) => ({
          id: m.id,
          memberCode: m.memberCode,
          nameEn: m.nameEn,
          nameMl: m.nameMl,
          houseNameEn: m.houseNameEn,
          wardNo: m.wardNo,
          status: m.status,
          // DPDP: NEVER return raw phoneE164 to client search results
          phoneMasked: maskFallbackPhone(m.phoneE164),
        })),
        receipts: receiptRows.map((r) => ({
          id: r.id,
          receiptNo: r.receiptNo,
          memberNameEn: r.memberNameEn,
          memberNameMl: r.memberNameMl,
          totalAmountPaise: Number(r.totalAmountPaise),
          paymentMethod: r.paymentMethod,
          paidDate: r.paidDate,
          status: r.status,
          utrReference: r.utrReference,
        })),
      },
      authResult.requestId,
    );
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Search could not be completed. Please try again.",
      undefined,
      authResult.requestId,
    );
  }
}
