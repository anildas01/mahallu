"use client";

import { useState } from "react";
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
import { AddPastCollectionDialog } from "./dialogs/AddPastCollectionDialog";
import { EditPastCollectionDialog } from "./dialogs/EditPastCollectionDialog";
import { DeletePastCollectionDialog } from "./dialogs/DeletePastCollectionDialog";
import { ReceiptDialog } from "@/components/payments/ReceiptDialog";
import { Member } from "@prisma/client";

interface HistoricalCollectionsProps {
    initialPayments: any[];
    members: Member[];
}

export default function HistoricalCollections({ initialPayments, members }: HistoricalCollectionsProps) {
    return (
        <div className="space-y-4">
            <div className="flex justify-end">
                <AddPastCollectionDialog members={members} />
            </div>

            {/* Desktop View */}
            <div className="hidden md:block rounded-md border bg-card overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Member</TableHead>
                            <TableHead>Period</TableHead>
                            <TableHead>Amount</TableHead>
                            <TableHead>Date Paid</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {initialPayments.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="text-center h-24 text-muted-foreground">
                                    No historical collections found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            initialPayments.map((payment) => (
                                <TableRow key={payment.id}>
                                    <TableCell className="font-medium">
                                        {payment.member.name}
                                        {payment.member.houseName && <span className="text-muted-foreground ml-2">({payment.member.houseName})</span>}
                                    </TableCell>
                                    <TableCell>{payment.month}/{payment.year}</TableCell>
                                    <TableCell>₹{payment.amountPaid}</TableCell>
                                    <TableCell>
                                        {payment.paidAt ? format(new Date(payment.paidAt), 'PP') : '-'}
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant={payment.status === "PAID" ? "default" : "secondary"}>
                                            {payment.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex justify-end gap-2">
                                            <ReceiptDialog payment={payment} />
                                            <EditPastCollectionDialog payment={payment} />
                                            <DeletePastCollectionDialog payment={payment} />
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Mobile View */}
            <div className="grid grid-cols-1 gap-4 md:hidden">
                {initialPayments.length === 0 ? (
                    <div className="text-center p-4 text-muted-foreground border rounded-md bg-card">
                        No historical collections found.
                    </div>
                ) : (
                    initialPayments.map((payment) => (
                        <div key={payment.id} className="flex flex-col p-4 border rounded-md bg-card gap-3">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="font-medium text-lg">{payment.member.name}</h3>
                                    <p className="text-sm text-muted-foreground">{payment.month}/{payment.year}</p>
                                </div>
                                <Badge variant={payment.status === "PAID" ? "default" : "secondary"}>
                                    {payment.status}
                                </Badge>
                            </div>
                            <div className="flex justify-between items-center text-sm">
                                <span className="text-muted-foreground">
                                    {payment.paidAt ? format(new Date(payment.paidAt), 'PP') : '-'}
                                </span>
                                <span className="font-semibold text-primary">₹{payment.amountPaid}</span>
                            </div>
                            <div className="flex justify-end gap-2 pt-2 border-t mt-1">
                                <ReceiptDialog payment={payment} />
                                <EditPastCollectionDialog payment={payment} />
                                <DeletePastCollectionDialog payment={payment} />
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
