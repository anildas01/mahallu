"use client";

import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { PaymentStatus } from "@prisma/client";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";
import { PaymentDialog } from "./PaymentDialog";

interface CollectionData {
    memberId: number;
    name: string;
    houseName: string | null;
    phone: string | null;
    monthlyAmount: number;
    paidAmount: number;
    status: PaymentStatus;
    paymentId?: number;
}

interface CollectionsTableProps {
    data: CollectionData[];
    month: number;
    year: number;
}

export function CollectionsTable({ data, month, year }: CollectionsTableProps) {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const { replace } = useRouter();

    function handleSearch(term: string) {
        const params = new URLSearchParams(searchParams);
        if (term) {
            params.set("query", term);
        } else {
            params.delete("query");
        }
        replace(`${pathname}?${params.toString()}`);
    }

    function changeMonth(delta: number) {
        const params = new URLSearchParams(searchParams);
        let newMonth = month + delta;
        let newYear = year;

        if (newMonth > 12) {
            newMonth = 1;
            newYear++;
        } else if (newMonth < 1) {
            newMonth = 12;
            newYear--;
        }

        params.set("month", newMonth.toString());
        params.set("year", newYear.toString());
        replace(`${pathname}?${params.toString()}`);
    }

    const monthName = new Date(year, month - 1).toLocaleString('default', { month: 'long' });

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search member..."
                        className="pl-9"
                        defaultValue={searchParams.get("query")?.toString()}
                        onChange={(e) => handleSearch(e.target.value)}
                    />
                </div>

                <div className="flex items-center gap-2 bg-card border rounded-md p-1">
                    <Button variant="ghost" size="icon" onClick={() => changeMonth(-1)}>
                        <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="min-w-[120px] text-center font-medium">
                        {monthName} {year}
                    </span>
                    <Button variant="ghost" size="icon" onClick={() => changeMonth(1)}>
                        <ChevronRight className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            {/* Desktop View */}
            <div className="hidden md:block rounded-md border bg-card">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Member</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Due</TableHead>
                            <TableHead>Paid</TableHead>
                            <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {data.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={5} className="text-center h-24 text-muted-foreground">
                                    No active members found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            data.map((item) => (
                                <TableRow key={item.memberId}>
                                    <TableCell>
                                        <div className="font-medium">{item.name}</div>
                                        <div className="text-xs text-muted-foreground">{item.houseName}</div>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant={
                                            item.status === "PAID" ? "default" :
                                                item.status === "PARTIAL" ? "secondary" : "outline"
                                        }>
                                            {item.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>₹{item.monthlyAmount}</TableCell>
                                    <TableCell className={item.paidAmount > 0 ? "text-green-600 font-medium" : "text-muted-foreground"}>
                                        ₹{item.paidAmount}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <PaymentDialog
                                            memberId={item.memberId}
                                            memberName={item.name}
                                            monthlyAmount={item.monthlyAmount}
                                            currentPaid={item.paidAmount}
                                            month={month}
                                            year={year}
                                        />
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Mobile View */}
            <div className="grid grid-cols-1 gap-4 md:hidden">
                {data.length === 0 ? (
                    <div className="text-center p-4 text-muted-foreground border rounded-md bg-card">
                        No active members found.
                    </div>
                ) : (
                    data.map((item) => (
                        <div key={item.memberId} className="flex flex-col p-4 border rounded-md bg-card gap-3">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="font-medium text-lg">{item.name}</h3>
                                    <p className="text-sm text-muted-foreground">{item.houseName || "No house info"}</p>
                                </div>
                                <Badge variant={
                                    item.status === "PAID" ? "default" :
                                        item.status === "PARTIAL" ? "secondary" : "outline"
                                }>
                                    {item.status}
                                </Badge>
                            </div>
                            <div className="flex justify-between items-center text-sm">
                                <span className="text-muted-foreground">Due: ₹{item.monthlyAmount}</span>
                                <span className={item.paidAmount > 0 ? "text-green-600 font-medium" : "text-muted-foreground"}>
                                    Paid: ₹{item.paidAmount}
                                </span>
                            </div>
                            <div className="flex justify-end pt-2 border-t mt-1">
                                <PaymentDialog
                                    memberId={item.memberId}
                                    memberName={item.name}
                                    monthlyAmount={item.monthlyAmount}
                                    currentPaid={item.paidAmount}
                                    month={month}
                                    year={year}
                                />
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
