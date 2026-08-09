"use client";

import { format } from "date-fns";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { AddPastExpenseDialog } from "./dialogs/AddPastExpenseDialog";
import { EditPastExpenseDialog } from "./dialogs/EditPastExpenseDialog";
import { Expense } from "@prisma/client";

interface HistoricalExpensesProps {
    initialExpenses: Expense[];
}

export default function HistoricalExpenses({ initialExpenses }: HistoricalExpensesProps) {
    return (
        <div className="space-y-4">
            <div className="flex justify-end">
                <AddPastExpenseDialog />
            </div>

            {/* Desktop View */}
            <div className="hidden md:block rounded-md border bg-card overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Title</TableHead>
                            <TableHead>Category</TableHead>
                            <TableHead>Amount</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {initialExpenses.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={5} className="text-center h-24 text-muted-foreground">
                                    No historical expenses found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            initialExpenses.map((expense) => (
                                <TableRow key={expense.id}>
                                    <TableCell className="font-medium">
                                        {format(new Date(expense.date), 'PP')}
                                    </TableCell>
                                    <TableCell>{expense.title}</TableCell>
                                    <TableCell>
                                        <Badge variant="outline">{expense.category}</Badge>
                                    </TableCell>
                                    <TableCell className="font-semibold text-destructive">
                                        -₹{expense.amount}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <EditPastExpenseDialog expense={expense} />
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Mobile View */}
            <div className="grid grid-cols-1 gap-4 md:hidden">
                {initialExpenses.length === 0 ? (
                    <div className="text-center p-4 text-muted-foreground border rounded-md bg-card">
                        No historical expenses found.
                    </div>
                ) : (
                    initialExpenses.map((expense) => (
                        <div key={expense.id} className="flex flex-col p-4 border rounded-md bg-card gap-3">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="font-medium text-lg">{expense.title}</h3>
                                    <p className="text-sm text-muted-foreground">{format(new Date(expense.date), 'PP')}</p>
                                </div>
                                <Badge variant="outline">{expense.category}</Badge>
                            </div>
                            <div className="flex justify-between items-center text-sm mt-1">
                                <span className="font-semibold text-destructive text-lg">-₹{expense.amount}</span>
                                <EditPastExpenseDialog expense={expense} />
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
