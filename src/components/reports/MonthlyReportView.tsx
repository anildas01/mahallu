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
                                    Balance: m.pendingAmount,
                                    GPay: m.isGpay ? "Yes" : "No",
                                    Receipt: m.receiptNo ? `Bk ${Math.ceil(m.receiptNo / 50)} / Pg ${m.receiptNo}` : "-"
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
                                    head: [['Member', 'House', 'Status', 'Due', 'Paid', 'Bal', 'GPay', 'Receipt']],
                                    body: data.details.map(m => [
                                        m.name,
                                        m.houseName || '',
                                        m.status,
                                        m.amountDue,
                                        m.amountPaid,
                                        m.pendingAmount,
                                        m.isGpay ? "Yes" : "No",
                                        m.receiptNo ? `Bk ${Math.ceil(m.receiptNo / 50)} / Pg ${m.receiptNo}` : "-"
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
                                {/* Desktop Table View */}
                                <div className="hidden md:block rounded-md border bg-card overflow-x-auto">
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
                                                        <TableCell className="font-medium whitespace-nowrap">
                                                            {member.name}
                                                        </TableCell>
                                                        <TableCell className="text-center truncate max-w-[200px]" title={member.houseName || ""}>
                                                            {member.houseName || "-"}
                                                        </TableCell>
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

                                {/* Mobile Cards View */}
                                <div className="grid grid-cols-1 gap-4 md:hidden">
                                    {pendingMembers.length === 0 ? (
                                        <div className="text-center p-8 border rounded-md bg-card text-muted-foreground">
                                            No pending/partially paid members for this month.
                                        </div>
                                    ) : (
                                        pendingMembers.map((member) => (
                                            <div key={member.memberId} className="flex flex-col p-4 border rounded-md bg-card gap-3">
                                                <div className="flex justify-between items-start">
                                                    <div>
                                                        <h3 className="font-medium text-lg">{member.name}</h3>
                                                        <p className="text-sm text-muted-foreground truncate">{member.houseName || "-"}</p>
                                                    </div>
                                                    <div className="flex gap-1">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100"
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
                                                </div>
                                                <div className="grid grid-cols-3 gap-2 text-sm pt-2 border-t mt-1 text-center">
                                                    <div>
                                                        <div className="text-muted-foreground text-xs mb-1">Due</div>
                                                        <div>₹{member.amountDue}</div>
                                                    </div>
                                                    <div>
                                                        <div className="text-muted-foreground text-xs mb-1">Paid</div>
                                                        <div className="text-green-600">₹{member.amountPaid}</div>
                                                    </div>
                                                    <div>
                                                        <div className="text-muted-foreground text-xs mb-1">Balance</div>
                                                        <div className="text-red-600 font-bold">₹{member.pendingAmount}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </TabsContent>

                            <TabsContent value="all" className="mt-4">
                                {/* Desktop Table View */}
                                <div className="hidden md:block rounded-md border bg-card overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Member</TableHead>
                                                <TableHead className="text-center">House</TableHead>
                                                <TableHead className="text-center">Status</TableHead>
                                                <TableHead className="text-center">Method</TableHead>
                                                <TableHead className="text-center">Receipt</TableHead>
                                                <TableHead className="text-right">Paid / Due</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {data.details.map((member) => (
                                                <TableRow key={member.memberId}>
                                                    <TableCell className="font-medium whitespace-nowrap">
                                                        {member.name}
                                                    </TableCell>
                                                    <TableCell className="text-center truncate max-w-[250px]" title={member.houseName || ""}>
                                                        {member.houseName || "-"}
                                                    </TableCell>
                                                    <TableCell className="text-center">
                                                        <Badge variant={member.status === "PAID" ? "default" : member.status === "PARTIAL" ? "secondary" : "destructive"}>
                                                            {member.status}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="text-center">
                                                        {member.amountPaid > 0 ? (
                                                            <Badge variant="outline" className={member.isGpay ? "text-blue-600 border-blue-200 bg-blue-50" : "text-green-600 border-green-200 bg-green-50"}>
                                                                {member.isGpay ? "GPay" : "Cash"}
                                                            </Badge>
                                                        ) : "-"}
                                                    </TableCell>
                                                    <TableCell className="text-center text-sm font-mono text-muted-foreground whitespace-nowrap">
                                                        {member.receiptNo ? `Bk ${Math.ceil(member.receiptNo / 50)} / Pg ${member.receiptNo}` : "-"}
                                                    </TableCell>
                                                    <TableCell className="text-right whitespace-nowrap">
                                                        <span className="text-green-600 font-medium">₹{member.amountPaid}</span>
                                                        <span className="text-muted-foreground"> / ₹{member.amountDue}</span>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>

                                {/* Mobile Cards View */}
                                <div className="grid grid-cols-1 gap-4 md:hidden">
                                    {data.details.length === 0 ? (
                                        <div className="text-center p-8 border rounded-md bg-card text-muted-foreground">
                                            No members found.
                                        </div>
                                    ) : (
                                        data.details.map((member) => (
                                            <div key={member.memberId} className="flex flex-col p-4 border rounded-md bg-card gap-3">
                                                <div className="flex justify-between items-start">
                                                    <div>
                                                        <h3 className="font-medium text-lg">{member.name}</h3>
                                                        <p className="text-sm text-muted-foreground truncate">{member.houseName || "-"}</p>
                                                    </div>
                                                    <Badge variant={member.status === "PAID" ? "default" : member.status === "PARTIAL" ? "secondary" : "destructive"}>
                                                        {member.status}
                                                    </Badge>
                                                </div>
                                                {member.amountPaid > 0 && (
                                                    <div className="flex justify-between items-center text-sm pt-2 border-t mt-1">
                                                        <span className="text-muted-foreground">Payment Method</span>
                                                        <Badge variant="outline" className={member.isGpay ? "text-blue-600 border-blue-200 bg-blue-50" : "text-green-600 border-green-200 bg-green-50"}>
                                                            {member.isGpay ? "GPay" : "Cash"}
                                                        </Badge>
                                                    </div>
                                                )}
                                                {member.receiptNo && (
                                                    <div className="flex justify-between items-center text-sm pt-2 border-t mt-1">
                                                        <span className="text-muted-foreground">Receipt</span>
                                                        <span className="font-mono text-xs">Bk {Math.ceil(member.receiptNo / 50)} / Pg {member.receiptNo}</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between items-center text-sm pt-2 border-t mt-1">
                                                    <span className="text-muted-foreground">Paid / Due</span>
                                                    <div>
                                                        <span className="font-semibold text-green-600">₹{member.amountPaid}</span>
                                                        <span className="text-muted-foreground"> / ₹{member.amountDue}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </TabsContent>
                        </Tabs>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}
