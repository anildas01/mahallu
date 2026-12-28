import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, HandCoins, ShieldAlert } from "lucide-react";
import { listExpensesAction } from "@/actions/expense.actions";
import { listOpeningBalancesAction } from "@/actions/opening-balance.actions";
import { ExpensesClient } from "@/components/expenses/ExpensesClient";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { getCurrentIstDateString } from "@/lib/dates";
import { canRolePerform } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Expenses & Opening Balances",
};

export default async function ExpensesPage() {
  const authResult = await requireSession([
    "PRESIDENT_ADMIN",
    "SECRETARY",
    "TREASURER",
    "AUDITOR",
  ]);

  if (!authResult.ok) {
    if (authResult.error.code === "UNAUTHORIZED") {
      redirect("/login?next=/expenses");
    }

    return (
      <div className="mx-auto max-w-xl py-8">
        <Card>
          <CardHeader>
            <div className="mb-2 inline-flex size-11 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <ShieldAlert className="size-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl leading-tight font-semibold tracking-tight">
              Access Restricted (403 Forbidden)
            </h1>
            <p className="lang-ml text-sm font-medium text-destructive">
              പ്രവേശനാനുമതിയില്ല — ചെലവ് രജിസ്റ്റർ കമ്മിറ്റി അംഗങ്ങൾക്ക് മാത്രം
            </p>
            <CardDescription>
              Expense vouchers and opening treasury balances are restricted to
              President / Admin, Secretary, Treasurer, and Auditor roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Field collectors can record receipts and review their own collected
            receipts in the Collections workspace.
          </CardContent>
          <CardFooter className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/collections">
                <HandCoins className="size-4" aria-hidden="true" />
                Go to Collections
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/dashboard">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Overview
              </Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  const canWrite = canRolePerform(authResult.actor.role, "expenses.create");
  const currentIstDate = getCurrentIstDateString();

  const [expensesRes, openingRes] = await Promise.all([
    listExpensesAction({ page: 1, pageSize: 25 }),
    listOpeningBalancesAction(),
  ]);

  const initialExpenses = expensesRes.ok
    ? expensesRes.data
    : {
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: 25,
        totalPages: 1,
        totalPostedPaise: 0,
        categories: [],
        fundCategories: [],
      };

  const initialOpeningBalances = openingRes.ok ? openingRes.data : [];

  return (
    <ExpensesClient
      canWrite={canWrite}
      currentIstDate={currentIstDate}
      initialExpenses={initialExpenses}
      initialOpeningBalances={initialOpeningBalances}
    />
  );
}
