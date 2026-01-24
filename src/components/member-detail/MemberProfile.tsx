import { Card, CardContent } from "@/components/ui/card";
import { Member } from "@prisma/client";

interface MemberProfileProps {
  member: Member;
  totalPending: number;
  totalPaid: number;
}

export function MemberProfile({ member, totalPending, totalPaid }: MemberProfileProps) {
  return (
    <Card>
      <CardContent className="p-6 space-y-4">
        <div className="flex justify-between items-start">
          <div>
            <h1 className="text-2xl font-bold">{member.name}</h1>
            <p className="text-muted-foreground">{member.houseName}</p>
            {member.phone && <p className="text-sm text-muted-foreground">Phase: {member.phone}</p>}
            <p className="font-semibold mt-2">Monthly Fee: ₹{member.monthlyAmount}</p>
          </div>
          <div className="text-right space-y-1">
            <div className="text-sm text-muted-foreground">Total Paid</div>
            <div className="text-xl font-bold text-green-600">₹{totalPaid}</div>
            <div className="text-sm text-muted-foreground mt-2">Total Pending</div>
            <div className="text-xl font-bold text-red-600">₹{totalPending}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
