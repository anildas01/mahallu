import { MemberProfile } from "@/components/member-detail/MemberProfile";
import { PaymentHistoryTable } from "@/components/member-detail/PaymentHistoryTable";
import { prisma } from "@/lib/prisma";
import { getMemberHistory } from "@/actions/payment.actions";
import { notFound } from "next/navigation";

export default async function MemberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const memberId = parseInt(id);

  if (isNaN(memberId)) return notFound();

  const member = await prisma.member.findUnique({
    where: { id: memberId },
  });

  if (!member) return notFound();

  const historyData = await getMemberHistory(memberId);

  return (
    <div className="p-6 space-y-6">
      <MemberProfile
        member={member}
        totalPending={historyData.totalPending}
        totalPaid={historyData.totalPaid}
      />
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">Payment History</h2>
        <PaymentHistoryTable history={historyData.history} memberId={memberId} />
      </div>
    </div>
  );
}
