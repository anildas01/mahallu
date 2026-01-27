import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Users, Wallet, AlertCircle, CreditCard, Banknote } from "lucide-react";
import { format } from "date-fns";

async function getStats() {
  const totalMembers = await prisma.member.count({
    where: { status: "ACTIVE" }
  });

  const currentMonth = new Date().getMonth() + 1;
  const currentYear = new Date().getFullYear();

  // Get total collected (PAID + PARTIAL) for current month
  const collectedThisMonth = await prisma.payment.aggregate({
    where: {
      month: currentMonth,
      year: currentYear,
      status: { in: ["PAID", "PARTIAL"] }
    },
    _sum: {
      amountPaid: true
    }
  });

  // Get total expenses for current month
  // NOTE: Simple check on month/year. Expenses schema has full Date object.
  const startOfMonth = new Date(currentYear, currentMonth - 1, 1);
  const endOfMonth = new Date(currentYear, currentMonth, 0);

  const expensesThisMonth = await prisma.expense.aggregate({
    where: {
      date: {
        gte: startOfMonth,
        lte: endOfMonth
      }
    },
    _sum: {
      amount: true
    }
  });

  // Count members who have PAID for current month
  const paidMembers = await prisma.payment.count({
    where: {
      month: currentMonth,
      year: currentYear,
      status: "PAID"
    }
  });

  // Pending = Total Active Members - Members who have PAID
  const pendingCount = totalMembers - paidMembers;

  const collectedAmount = collectedThisMonth._sum.amountPaid || 0;
  const expenseAmount = expensesThisMonth._sum.amount || 0;
  // Balance is strictly defined as (Collections - Expenses) for the period, 
  // OR usually logic is "Current Month Balance" = CollectionsThisMonth - ExpensesThisMonth
  const monthlyBalance = collectedAmount - expenseAmount;

  // Get recent payments with member details
  const recentPayments = await prisma.payment.findMany({
    where: {
      status: { in: ["PAID", "PARTIAL"] }
    },
    include: {
      member: {
        select: {
          name: true
        }
      }
    },
    orderBy: {
      paidAt: "desc"
    },
    take: 5
  });

  return {
    totalMembers,
    collected: collectedAmount,
    expenses: expenseAmount,
    balance: monthlyBalance,
    pending: pendingCount,
    recentPayments: recentPayments as Array<typeof recentPayments[number]>
  };
}

export default async function Dashboard() {
  const stats = await getStats();

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Collected (Month)</CardTitle>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">₹{stats.collected.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground">
              Current month revenue
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Expenses (Month)</CardTitle>
            <CreditCard className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">₹{stats.expenses.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground">
              Current month spending
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Balance (Month)</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${stats.balance >= 0 ? 'text-blue-600' : 'text-red-600'}`}>
              ₹{stats.balance.toLocaleString()}
            </div>
            <p className="text-xs text-muted-foreground">
              Net flow this month
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Pending Collections</CardTitle>
            <AlertCircle className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">{stats.pending}</div>
            <p className="text-xs text-muted-foreground">
              Members yet to pay
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <Card className="col-span-4">
          <CardHeader>
            <CardTitle>Recent Payments</CardTitle>
          </CardHeader>
          <CardContent>
            {stats.recentPayments.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                No recent payments to display.
              </div>
            ) : (
              <div className="space-y-4">
                {stats.recentPayments.map((payment) => (
                  <div
                    key={payment.id}
                    className="flex items-center justify-between border-b pb-3 last:border-0 last:pb-0"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium">{payment.member.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {format(new Date(payment.paidAt!), "MMM d, yyyy")} • {payment.month}/{payment.year}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium">₹{payment.amountPaid?.toLocaleString()}</p>
                      <p className="text-xs text-muted-foreground capitalize">{payment.status.toLowerCase()}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
