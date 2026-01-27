"use client";

import { useEffect, useState, useTransition } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getMonthlyReport, MonthlyReportSummary } from "@/actions/report.actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Share2 } from "lucide-react";
import { PaymentDialog } from "@/components/collections/PaymentDialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface MonthlyReportViewProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    month: number;
    year: number;
    monthName: string;
}

export function MonthlyReportView({ open, onOpenChange, month, year, monthName }: MonthlyReportViewProps) {
    const [data, setData] = useState<MonthlyReportSummary | null>(null);
    const [isPending, startTransition] = useTransition();

    useEffect(() => {
        if (open) {
            startTransition(async () => {
                const report = await getMonthlyReport(month, year);
                setData(report);
            });
        }
    }, [open, month, year]);

    const pendingMembers = data?.details.filter(m => m.status !== "PAID") || [];

    // Calculate performance
    const performance = data && data.expectedAmount > 0
        ? Math.round((data.paidAmount / data.expectedAmount) * 100)
        : 0;

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto sm:w-[800px]">
                <SheetHeader className="mb-6">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div>
                            <SheetTitle className="text-2xl">{monthName} {year} Detailed Report</SheetTitle>
                            <SheetDescription>
                                Detailed breakdown of collections and pending payments.
                            </SheetDescription>
                        </div>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={async () => {
                                if (!data) return;
                                const XLSX = await import('xlsx');
                                const worksheet = XLSX.utils.json_to_sheet(data.details.map(m => ({
                                    Member: m.name,
                                    House: m.houseName,
                                    Status: m.status,
                                    Due: m.amountDue,
                                    Paid: m.amountPaid,
                                    Balance: m.pendingAmount
                                })));
                                const workbook = XLSX.utils.book_new();
                                XLSX.utils.book_append_sheet(workbook, worksheet, `${monthName} ${year}`);
                                XLSX.writeFile(workbook, `Report_${monthName}_${year}.xlsx`);
                            }}>
                                <Share2 className="mr-2 h-4 w-4 rotate-180" /> Excel
                            </Button>

                            <Button variant="outline" size="sm" onClick={async () => {
                                if (!data) return;
                                const jsPDF = (await import('jspdf')).default;
                                const autoTable = (await import('jspdf-autotable')).default;
                                const doc = new jsPDF();

                                doc.text(`${monthName} ${year} Detailed Report`, 14, 22);

                                autoTable(doc, {
                                    startY: 30,
                                    head: [['Member', 'House', 'Status', 'Due', 'Paid', 'Balance']],
                                    body: data.details.map(m => [
                                        m.name,
                                        m.houseName || '',
                                        m.status,
                                        m.amountDue,
                                        m.amountPaid,
                                        m.pendingAmount
                                    ]),
                                });
                                doc.save(`Report_${monthName}_${year}.pdf`);
                            }}>
                                <Share2 className="mr-2 h-4 w-4 rotate-180" /> PDF
                            </Button>
                        </div>
                    </div>
                </SheetHeader>

                {isPending || !data ? (
                    <div className="flex justify-center py-20">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                ) : (
                    <div className="space-y-6">
                        {/* Summary Cards */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">Expected</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold">₹{data.expectedAmount.toLocaleString()}</div>
                                </CardContent>
                            </Card>
                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">Collected</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold text-green-600">₹{data.paidAmount.toLocaleString()}</div>
                                </CardContent>
                            </Card>
                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">Pending</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold text-red-600">₹{data.pendingAmount.toLocaleString()}</div>
                                </CardContent>
                            </Card>
                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-medium text-muted-foreground">Performance</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className={cn("text-2xl font-bold", performance === 100 ? "text-green-600" : performance < 50 ? "text-red-600" : "text-yellow-600")}>
                                        {performance}%
                                    </div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* Detailed Tabs */}
                        <Tabs defaultValue="pending" className="w-full">
                            <TabsList className="grid w-full grid-cols-2">
                                <TabsTrigger value="pending">Pending Members ({pendingMembers.length})</TabsTrigger>
                                <TabsTrigger value="all">All Members ({data.details.length})</TabsTrigger>
                            </TabsList>

                            <TabsContent value="pending" className="mt-4">
                                <div className="rounded-md border bg-card overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Member</TableHead>
                                                <TableHead className="text-center">House</TableHead>
                                                <TableHead className="text-right">Due</TableHead>
                                                <TableHead className="text-right">Paid</TableHead>
                                                <TableHead className="text-right">Balance</TableHead>
                                                <TableHead className="text-center">Action</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {pendingMembers.length === 0 ? (
                                                <TableRow>
                                                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                                                        No pending/partially paid members for this month.
                                                    </TableCell>
                                                </TableRow>
                                            ) : (
                                                pendingMembers.map((member) => (
                                                    <TableRow key={member.memberId}>
                                                        <TableCell className="font-medium">
                                                            <div>{member.name}</div>
                                                            <div className="text-xs text-muted-foreground sm:hidden">
                                                                {member.houseName}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-center hidden sm:table-cell">{member.houseName || "-"}</TableCell>
                                                        <TableCell className="text-right">₹{member.amountDue}</TableCell>
                                                        <TableCell className="text-right text-green-600">₹{member.amountPaid}</TableCell>
                                                        <TableCell className="text-right text-red-600 font-bold">₹{member.pendingAmount}</TableCell>
                                                        <TableCell className="text-center">
                                                            <div className="flex items-center justify-center gap-2">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100"
                                                                    title="Send WhatsApp Reminder"
                                                                    onClick={() => {
                                                                        const text = `Assalamu Alaikum ${member.name}, checking in regarding your Mahallu Fund dues of ₹${member.pendingAmount} for ${monthName} ${year}. Jazakallah Khair.`;
                                                                        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
                                                                    }}
                                                                >
                                                                    <Share2 className="h-4 w-4" />
                                                                </Button>
                                                                <PaymentDialog
                                                                    memberId={member.memberId}
                                                                    memberName={member.name}
                                                                    monthlyAmount={member.amountDue}
                                                                    currentPaid={member.amountPaid}
                                                                    month={month}
                                                                    year={year}
                                                                    triggerText="Pay"
                                                                    compact
                                                                />
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                ))
                                            )}
                                        </TableBody>
                                    </Table>
                                </div>
                            </TabsContent>

                            <TabsContent value="all" className="mt-4">
                                <div className="rounded-md border bg-card overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Member</TableHead>
                                                <TableHead className="text-center">House</TableHead>
                                                <TableHead className="text-center">Status</TableHead>
                                                <TableHead className="text-right">Paid / Due</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {data.details.map((member) => (
                                                <TableRow key={member.memberId}>
                                                    <TableCell className="font-medium">
                                                        <div>{member.name}</div>
                                                        <div className="text-xs text-muted-foreground sm:hidden">
                                                            {member.houseName}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-center hidden sm:table-cell">{member.houseName || "-"}</TableCell>
                                                    <TableCell className="text-center">
                                                        <Badge variant={member.status === "PAID" ? "default" : member.status === "PARTIAL" ? "secondary" : "destructive"}>
                                                            {member.status}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <span className="text-green-600 font-medium">₹{member.amountPaid}</span>
                                                        <span className="text-muted-foreground"> / ₹{member.amountDue}</span>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </TabsContent>
                        </Tabs>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}
