import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PaymentStatus } from "@prisma/client";
import { format } from "date-fns";
import { PaymentDialog } from "../collections/PaymentDialog";

interface HistoryItem {
  month: number;
  year: number;
  status: PaymentStatus;
  amountDue: number;
  amountPaid: number;
  paidAt: Date | null;
}

interface PaymentHistoryTableProps {
  history: HistoryItem[];
  memberId: number;
}

export function PaymentHistoryTable({ history, memberId }: PaymentHistoryTableProps) {
  return (
    <div className="border rounded-md">
      <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr>
            <th className="p-3 text-left">Month</th>
            <th className="p-3 text-left">Due</th>
            <th className="p-3 text-left">Paid</th>
            <th className="p-3 text-left">Status</th>
            <th className="p-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody>
          {history.map((item, index) => {
            const monthName = new Date(item.year, item.month - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
            return (
              <tr key={index} className="border-t">
                <td className="p-3 font-medium">{monthName}</td>
                <td className="p-3">₹{item.amountDue}</td>
                <td className="p-3 text-green-600">₹{item.amountPaid}</td>
                <td className="p-3">
                  <Badge
                    variant={item.status === "PAID" ? "default" : item.status === "PARTIAL" ? "secondary" : "destructive"}
                  >
                    {item.status}
                  </Badge>
                </td>
                <td className="p-3 text-right">
                  {item.status !== "PAID" && (
                    <PaymentDialog
                      memberId={memberId}
                      memberName="" // Optional in dialog context inside row
                      monthlyAmount={item.amountDue}
                      currentPaid={item.amountPaid}
                      month={item.month}
                      year={item.year}
                      triggerText="Pay"
                      compact
                    />
                  )}
                  {item.status === "PAID" && item.paidAt && (
                    <span className="text-xs text-muted-foreground">
                      Paid on {format(new Date(item.paidAt), 'dd MMM yyyy')}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
          {history.length === 0 && (
            <tr>
              <td colSpan={5} className="p-4 text-center text-muted-foreground">
                No payment history available.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
