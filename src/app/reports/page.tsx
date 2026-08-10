"use client";

import { useState, useEffect, useTransition } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { getMonthlyReport, MonthlyReportSummary } from "@/actions/report.actions";
import { Loader2 } from "lucide-react";

export default function ReportsPage() {
    const [month, setMonth] = useState<string>(String(new Date().getMonth() + 1));
    const [year, setYear] = useState<string>(String(new Date().getFullYear()));
    const [report, setReport] = useState<MonthlyReportSummary | null>(null);
    const [isPending, startTransition] = useTransition();

    const months = [
        { value: "1", label: "January" },
        { value: "2", label: "February" },
        { value: "3", label: "March" },
        { value: "4", label: "April" },
        { value: "5", label: "May" },
        { value: "6", label: "June" },
        { value: "7", label: "July" },
        { value: "8", label: "August" },
        { value: "9", label: "September" },
        { value: "10", label: "October" },
        { value: "11", label: "November" },
        { value: "12", label: "December" },
    ];

    const years = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - 2 + i));

    useEffect(() => {
        fetchReport();
    }, [month, year]);

    const fetchReport = () => {
        startTransition(async () => {
            const data = await getMonthlyReport(Number(month), Number(year));
            setReport(data);
        });
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
                <h1 className="text-3xl font-bold tracking-tight">Monthly Reports</h1>
                <div className="flex gap-2">
                    <Select value={month} onValueChange={setMonth}>
                        <SelectTrigger className="w-[140px]">
                            <SelectValue placeholder="Month" />
                        </SelectTrigger>
                        <SelectContent>
                            {months.map((m) => (
                                <SelectItem key={m.value} value={m.value}>
                                    {m.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select value={year} onValueChange={setYear}>
                        <SelectTrigger className="w-[100px]">
                            <SelectValue placeholder="Year" />
                        </SelectTrigger>
                        <SelectContent>
                            {years.map((y) => (
                                <SelectItem key={y} value={y}>
                                    {y}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {isPending ? (
                <div className="flex justify-center py-20">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
            ) : report ? (
                <>
                    <div className="grid gap-4 md:grid-cols-3">
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium">Expected Amount</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold">₹{report.expectedAmount.toLocaleString()}</div>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium">Collected Amount</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-green-600">₹{report.paidAmount.toLocaleString()}</div>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium">Pending Amount</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-red-600">₹{report.pendingAmount.toLocaleString()}</div>
                            </CardContent>
                        </Card>
                    </div>

                    <Card>
                        <CardHeader>
                            <CardTitle>Detailed Breakdown</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Member</TableHead>
                                            <TableHead>House</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead className="text-right">Due</TableHead>
                                            <TableHead className="text-right">Paid</TableHead>
                                            <TableHead className="text-right">Pending</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {report.details.map((item) => (
                                            <TableRow key={item.memberId}>
                                                <TableCell className="font-medium whitespace-nowrap">{item.name}</TableCell>
                                                <TableCell className="whitespace-nowrap">{item.houseName || "-"}</TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant={
                                                            item.status === "PAID"
                                                                ? "default"
                                                                : item.status === "PARTIAL"
                                                                    ? "secondary"
                                                                    : "destructive"
                                                        }
                                                    >
                                                        {item.status}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-right">₹{item.amountDue}</TableCell>
                                                <TableCell className="text-right text-green-600">₹{item.amountPaid}</TableCell>
                                                <TableCell className="text-right text-red-600">
                                                    {item.pendingAmount > 0 ? `₹${item.pendingAmount}` : "-"}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                        {report.details.length === 0 && (
                                            <TableRow>
                                                <TableCell colSpan={6} className="text-center py-4">
                                                    No active members found for this period.
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>
                </>
            ) : null}
        </div>
    );
}
