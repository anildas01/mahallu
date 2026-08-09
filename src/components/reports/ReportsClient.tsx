"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { YearlyReportItem } from "@/actions/report.actions";
import { cn } from "@/lib/utils";
import { MonthlyReportView } from "@/components/reports/MonthlyReportView";
import { Button } from "@/components/ui/button";
import { Download, Share2 } from "lucide-react";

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

    const handleExportExcel = async () => {
        const XLSX = await import('xlsx');
        const worksheet = XLSX.utils.json_to_sheet(report.map(item => ({
            Period: `${item.monthName} ${initialYear}`,
            Collected: item.paidAmount,
            Expected: item.expectedAmount,
            Pending: item.pendingAmount,
            Performance: `${Math.round((item.paidAmount / (item.expectedAmount || 1)) * 100)}%`
        })));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, `Reports ${initialYear}`);
        XLSX.writeFile(workbook, `Mahallu_Report_${initialYear}.xlsx`);
    };

    const handleExportPDF = async () => {
        const jsPDF = (await import('jspdf')).default;
        const autoTable = (await import('jspdf-autotable')).default;

        const doc = new jsPDF();

        doc.setFontSize(18);
        doc.text(`Mahallu Fund Report - ${initialYear}`, 14, 22);

        doc.setFontSize(11);
        doc.setTextColor(100);

        // Calculate totals
        const totalCollected = report.reduce((sum, item) => sum + item.paidAmount, 0);
        const totalExpected = report.reduce((sum, item) => sum + item.expectedAmount, 0);
        const totalPending = report.reduce((sum, item) => sum + item.pendingAmount, 0);

        doc.text(`Total Collected: ${totalCollected.toLocaleString()}`, 14, 30);
        doc.text(`Total Expected: ${totalExpected.toLocaleString()}`, 14, 36);
        doc.text(`Total Pending: ${totalPending.toLocaleString()}`, 14, 42);

        autoTable(doc, {
            startY: 50,
            head: [['Period', 'Collected', 'Expected', 'Pending', 'Performance']],
            body: report.map(item => [
                `${item.monthName} ${initialYear}`,
                item.paidAmount.toLocaleString(),
                item.expectedAmount.toLocaleString(),
                item.pendingAmount.toLocaleString(),
                `${Math.round((item.paidAmount / (item.expectedAmount || 1)) * 100)}%`
            ]),
            headStyles: { fillColor: [22, 163, 74] }, // Green header
        });

        doc.save(`Mahallu_Report_${initialYear}.pdf`);
    };

    const handleShare = () => {
        const totalCollected = report.reduce((sum, item) => sum + item.paidAmount, 0);
        const totalPending = report.reduce((sum, item) => sum + item.pendingAmount, 0);

        const text = `*Mahallu Fund Report - ${initialYear}*\n\nTotal Collected: ₹${totalCollected.toLocaleString()}\nTotal Pending: ₹${totalPending.toLocaleString()}\n\nView details: ${window.location.href}`;
        const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(url, '_blank');
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
                <h1 className="text-3xl font-bold tracking-tight">Financial Reports</h1>
                <div className="flex flex-wrap gap-2 justify-start sm:justify-end">
                    <Button variant="outline" size="sm" onClick={handleExportExcel} className="hidden sm:flex">
                        <Download className="mr-2 h-4 w-4" /> Excel
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleExportPDF}>
                        <Download className="mr-2 h-4 w-4" /> PDF
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleShare}>
                        <Share2 className="mr-2 h-4 w-4" /> Share
                    </Button>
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

            {/* Desktop View */}
            <div className="hidden md:block">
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
            </div>

            {/* Mobile View */}
            <div className="md:hidden space-y-4">
                <h2 className="text-xl font-semibold tracking-tight">Year General Report</h2>
                <div className="grid grid-cols-1 gap-4">
                    {report.map((item) => {
                        const performance = item.expectedAmount > 0
                            ? Math.round((item.paidAmount / item.expectedAmount) * 100)
                            : 0;
                        return (
                            <div 
                                key={item.month} 
                                className="flex flex-col p-4 border rounded-md bg-card gap-2 cursor-pointer hover:bg-muted/50 transition-colors"
                                onClick={() => handleMonthClick(item)}
                            >
                                <div className="flex justify-between items-start">
                                    <h3 className="font-medium text-lg leading-tight">{item.monthName} {initialYear}</h3>
                                    <span className={cn("text-sm font-bold", performance === 100 ? "text-green-600" : performance < 50 ? "text-red-600" : "text-yellow-600")}>
                                        {performance}%
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t text-sm">
                                    <div>
                                        <p className="text-muted-foreground text-xs">Collected</p>
                                        <p className="text-green-600 font-medium">₹{item.paidAmount.toLocaleString()}</p>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs">Expected</p>
                                        <p>₹{item.expectedAmount.toLocaleString()}</p>
                                    </div>
                                    <div className="col-span-2">
                                        <p className="text-muted-foreground text-xs">Pending</p>
                                        <p className="text-red-600 font-medium">₹{item.pendingAmount.toLocaleString()}</p>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>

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
