
import { ExpenseDialog } from "@/components/expenses/ExpenseDialog";
import { EditExpenseDialog } from "@/components/expenses/EditExpenseDialog";
import { getExpenses } from "@/actions/expense.actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
    const expenses = await getExpenses();

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <h1 className="text-3xl font-bold tracking-tight">Expenses Management</h1>
                <ExpenseDialog />
            </div>

            {/* Desktop View */}
            <div className="hidden md:block">
                <Card>
                    <CardHeader>
                        <CardTitle>Recent Expenses</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Date</TableHead>
                                    <TableHead>Title</TableHead>
                                    <TableHead>Category</TableHead>
                                    <TableHead className="text-right">Amount</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {expenses.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                            No expenses recorded yet.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    expenses.map((expense) => (
                                        <TableRow key={expense.id}>
                                            <TableCell>{format(new Date(expense.date), "MMM dd, yyyy")}</TableCell>
                                            <TableCell>
                                                <div className="font-medium">{expense.title}</div>
                                                <div className="text-xs text-muted-foreground">{expense.description}</div>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="secondary">{expense.category}</Badge>
                                            </TableCell>
                                            <TableCell className="text-right font-medium text-red-600">
                                                -₹{expense.amount.toLocaleString()}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <EditExpenseDialog expense={expense} />
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </div>

            {/* Mobile View */}
            <div className="md:hidden space-y-4">
                <h2 className="text-xl font-semibold tracking-tight">Recent Expenses</h2>
                <div className="grid grid-cols-1 gap-4">
                    {expenses.length === 0 ? (
                        <div className="text-center p-4 text-muted-foreground border rounded-md bg-card">
                            No expenses recorded yet.
                        </div>
                    ) : (
                        expenses.map((expense) => (
                            <div key={expense.id} className="flex flex-col p-4 border rounded-md bg-card gap-2">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <h3 className="font-medium text-lg leading-tight">{expense.title}</h3>
                                        <p className="text-xs text-muted-foreground mt-1">{format(new Date(expense.date), "MMM dd, yyyy")}</p>
                                    </div>
                                    <span className="font-bold text-red-600 whitespace-nowrap">-₹{expense.amount.toLocaleString()}</span>
                                </div>
                                {expense.description && (
                                    <p className="text-sm text-muted-foreground mt-1">{expense.description}</p>
                                )}
                                <div className="mt-2 pt-2 border-t flex justify-between items-center">
                                    <Badge variant="secondary">{expense.category}</Badge>
                                    <EditExpenseDialog expense={expense} />
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}
