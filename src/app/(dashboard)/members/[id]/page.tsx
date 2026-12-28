import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getMemberLedgerAction } from "@/actions/member.actions";
import { MemberLedgerClient } from "@/components/members/MemberLedgerClient";
import { ALL_ROLES } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Member Vari Ledger & DPDP Governance",
};

interface MemberDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function MemberDetailPage({
  params,
}: MemberDetailPageProps) {
  const authResult = await requireSession(ALL_ROLES);
  const { id } = await params;

  if (!authResult.ok) {
    redirect(`/login?next=/members/${encodeURIComponent(id)}`);
  }

  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    notFound();
  }

  const ledgerResult = await getMemberLedgerAction({ memberId: numericId });
  if (!ledgerResult.ok) {
    if (ledgerResult.error.code === "NOT_FOUND") {
      notFound();
    }
    throw new Error(ledgerResult.error.message);
  }

  return (
    <MemberLedgerClient
      initialLedger={ledgerResult.data}
      currentActor={authResult.actor}
    />
  );
}
