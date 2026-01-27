"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { YearlyReportItem } from "@/actions/report.actions";
import { cn } from "@/lib/utils";
import { MonthlyReportView } from "@/components/reports/MonthlyReportView";

interface ReportsClientProps {
    initialYear: number;
    report: YearlyReportItem[];
}

export function ReportsClient({ initialYear, report }: ReportsClientProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [selectedMonth, setSelectedMonth] = useState<{ month: number; year: number; monthName: string } | null>(null);
    const [isViewOpen, setIsViewOpen] = useState(false);

    // Generate last 5 years
    const years = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - 2 + i));

    const handleYearChange = (newYear: string) => {
        // Navigate to the same URL but with the new year param to trigger a server re-fetch
        router.push(`/reports?year=${newYear}`);
        // Close detailed view if open, as context changes
        setIsViewOpen(false);
    };

    const handleMonthClick = (item: YearlyReportItem) => {
        setSelectedMonth({
            month: item.month,
            year: initialYear,
            monthName: item.monthName
        });
        setIsViewOpen(true);
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
                <h1 className="text-3xl font-bold tracking-tight">Financial Reports</h1>
                <div className="flex gap-2">
                    <Select value={String(initialYear)} onValueChange={handleYearChange}>
                        <SelectTrigger className="w-[120px]">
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

            <Card>
                <CardHeader>
                    <CardTitle>Year General Report</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Period</TableHead>
                                <TableHead>Collected</TableHead>
                                <TableHead>Expected</TableHead>
                                <TableHead>Pending</TableHead>
                                <TableHead>Performance</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {report.map((item) => {
                                const performance = item.expectedAmount > 0
                                    ? Math.round((item.paidAmount / item.expectedAmount) * 100)
                                    : 0;

                                return (
                                    <TableRow
                                        key={item.month}
                                        className="cursor-pointer hover:bg-muted/50 transition-colors"
                                        onClick={() => handleMonthClick(item)}
                                    >
                                        <TableCell className="font-medium">{item.monthName} {initialYear}</TableCell>
                                        <TableCell className="text-green-600 font-medium">₹{item.paidAmount.toLocaleString()}</TableCell>
                                        <TableCell>₹{item.expectedAmount.toLocaleString()}</TableCell>
                                        <TableCell className="text-red-600 font-medium">₹{item.pendingAmount.toLocaleString()}</TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <span className={cn("text-sm font-bold", performance === 100 ? "text-green-600" : performance < 50 ? "text-red-600" : "text-yellow-600")}>
                                                    {performance}%
                                                </span>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                )
                            })}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            {selectedMonth && (
                <MonthlyReportView
                    open={isViewOpen}
                    onOpenChange={setIsViewOpen}
                    month={selectedMonth.month}
                    year={selectedMonth.year}
                    monthName={selectedMonth.monthName}
                />
            )}
        </div>
    );
}
