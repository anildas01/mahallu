"use client";

import { useEffect, useState, useTransition } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { getMemberHistory, MemberHistory } from "@/actions/payment.actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Download, Share2 } from "lucide-react";
import { PaymentDialog } from "@/components/collections/PaymentDialog";
import { ReceiptDialog } from "@/components/payments/ReceiptDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Member } from "@prisma/client";
import { format } from "date-fns";

interface MemberDetailSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    member: Member | null;
}

export function MemberDetailSheet({ open, onOpenChange, member }: MemberDetailSheetProps) {
    const [data, setData] = useState<MemberHistory | null>(null);
    const [isPending, startTransition] = useTransition();
    
    // Default to current year, but user can change it
    const currentYear = String(new Date().getFullYear());
    const [selectedYear, setSelectedYear] = useState<string>("ALL");
    const [selectedStatus, setSelectedStatus] = useState<string>("ALL");

    useEffect(() => {
        if (open && member) {
            startTransition(async () => {
                const history = await getMemberHistory(member.id);
                setData(history);
            });
        }
    }, [open, member]);

    if (!member) return null;

    // Filter history based on year and status
    const filteredHistory = data?.history.filter(h => {
        const matchYear = selectedYear === "ALL" || String(h.year) === selectedYear;
        
        let matchStatus = true;
        if (selectedStatus === "PAID") matchStatus = h.status === "PAID";
        if (selectedStatus === "UNPAID") matchStatus = h.status === "PENDING" || h.status === "PARTIAL";
        
        return matchYear && matchStatus;
    }) || [];

    // Extract unique years from history for the filter dropdown
    const availableYears = data 
        ? Array.from(new Set(data.history.map(h => String(h.year)))).sort().reverse()
        : [currentYear];

    const handleExportExcel = async () => {
        if (!data) return;
        const XLSX = await import('xlsx');
        const worksheet = XLSX.utils.json_to_sheet(filteredHistory.map(m => ({
            Period: `${format(new Date(m.year, m.month - 1), 'MMMM')} ${m.year}`,
            Status: m.status,
            Due: m.amountDue,
            Paid: m.amountPaid,
            Balance: m.amountDue - m.amountPaid,
            PaidDate: m.paidAt ? format(new Date(m.paidAt), 'dd/MM/yyyy') : "-",
            GPay: m.isGpay ? "Yes" : "No",
            Receipt: m.receiptNo ? `Bk ${Math.ceil(m.receiptNo / 50)} / Pg ${m.receiptNo}` : "-"
        })));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, `${member.name} History`);
        XLSX.writeFile(workbook, `History_${member.name.replace(/\s+/g, '_')}_${selectedYear}.xlsx`);
    };

    const handleExportPDF = async () => {
        if (!data) return;
        const jsPDF = (await import('jspdf')).default;
        const autoTable = (await import('jspdf-autotable')).default;
        const doc = new jsPDF();

        doc.setFontSize(16);
        doc.text(`${member.name} - Payment History ${selectedYear !== "ALL" ? selectedYear : ""}`, 14, 22);

        doc.setFontSize(11);
        doc.setTextColor(100);
        doc.text(`Total Paid: ${data.totalPaid.toLocaleString()}   |   Total Pending: ${data.totalPending.toLocaleString()}`, 14, 30);

        autoTable(doc, {
            startY: 38,
            head: [['Period', 'Status', 'Due', 'Paid', 'Bal', 'Date', 'Receipt']],
            body: filteredHistory.map(m => [
                `${format(new Date(m.year, m.month - 1), 'MMM')} ${m.year}`,
                m.status,
                m.amountDue,
                m.amountPaid,
                m.amountDue - m.amountPaid,
                m.paidAt ? format(new Date(m.paidAt), 'dd/MM/yy') : "-",
                m.receiptNo ? `Bk ${Math.ceil(m.receiptNo / 50)}/Pg ${m.receiptNo}` : "-"
            ]),
        });
        doc.save(`History_${member.name.replace(/\s+/g, '_')}_${selectedYear}.pdf`);
    };

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto sm:w-[800px]">
                <SheetHeader className="mb-6">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div>
                            <SheetTitle className="text-2xl">{member.name}</SheetTitle>
                            <SheetDescription>
                                {member.houseName ? `${member.houseName} • ` : ""}
                                {member.phone || "No Phone"}
                            </SheetDescription>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Select value={selectedYear} onValueChange={setSelectedYear}>
                                <SelectTrigger className="w-[110px] h-9">
                                    <SelectValue placeholder="Year" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ALL">All Years</SelectItem>
                                    {availableYears.map(y => (
                                        <SelectItem key={y} value={y}>{y}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                                <SelectTrigger className="w-[110px] h-9">
                                    <SelectValue placeholder="Status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ALL">All Status</SelectItem>
                                    <SelectItem value="PAID">Paid</SelectItem>
                                    <SelectItem value="UNPAID">Unpaid</SelectItem>
                                </SelectContent>
                            </Select>
                            <Button variant="outline" size="sm" onClick={handleExportExcel} disabled={!data}>
                                <Download className="mr-2 h-4 w-4" /> Excel
                            </Button>
                            <Button variant="outline" size="sm" onClick={handleExportPDF} disabled={!data}>
                                <Download className="mr-2 h-4 w-4" /> PDF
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
                        <div className="grid grid-cols-2 gap-4">
                            <Card className="bg-green-50/50 border-green-100">
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-medium text-green-800">Total Paid (All Time)</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold text-green-700">₹{data.totalPaid.toLocaleString()}</div>
                                </CardContent>
                            </Card>
                            <Card className="bg-red-50/50 border-red-100">
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-medium text-red-800">Total Pending (All Time)</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold text-red-700">₹{data.totalPending.toLocaleString()}</div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* Desktop Table View */}
                        <div className="hidden md:block rounded-md border bg-card overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Period</TableHead>
                                        <TableHead className="text-center">Status</TableHead>
                                        <TableHead className="text-right">Due</TableHead>
                                        <TableHead className="text-right">Paid</TableHead>
                                        <TableHead className="text-right">Balance</TableHead>
                                        <TableHead className="text-center">Receipt</TableHead>
                                        <TableHead className="text-center">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {filteredHistory.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                                No payment history found for {selectedYear}.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        filteredHistory.map((h, i) => (
                                            <TableRow key={`${h.month}-${h.year}-${i}`}>
                                                <TableCell className="font-medium whitespace-nowrap">
                                                    {format(new Date(h.year, h.month - 1), 'MMMM yyyy')}
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <Badge variant={h.status === "PAID" ? "default" : h.status === "PARTIAL" ? "secondary" : "destructive"}>
                                                        {h.status}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-right">₹{h.amountDue}</TableCell>
                                                <TableCell className="text-right text-green-600">₹{h.amountPaid}</TableCell>
                                                <TableCell className="text-right text-red-600 font-bold">
                                                    ₹{h.amountDue - h.amountPaid > 0 ? h.amountDue - h.amountPaid : 0}
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    {h.receiptNo ? (
                                                        <div className="flex items-center justify-center gap-2">
                                                            <span className="text-xs text-muted-foreground font-mono">
                                                                Bk {Math.ceil(h.receiptNo / 50)}/Pg {h.receiptNo}
                                                            </span>
                                                            <ReceiptDialog 
                                                                payment={{
                                                                    id: h.paymentId,
                                                                    memberId: member.id,
                                                                    member: member,
                                                                    amountPaid: h.amountPaid,
                                                                    month: h.month,
                                                                    year: h.year,
                                                                    paidAt: h.paidAt,
                                                                    receiptNo: h.receiptNo
                                                                }} 
                                                            />
                                                        </div>
                                                    ) : "-"}
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    {h.status !== "PAID" ? (
                                                        <PaymentDialog
                                                            memberId={member.id}
                                                            memberName={member.name}
                                                            monthlyAmount={h.amountDue}
                                                            currentPaid={h.amountPaid}
                                                            month={h.month}
                                                            year={h.year}
                                                            triggerText="Pay"
                                                            compact
                                                        />
                                                    ) : (
                                                        <span className="text-muted-foreground text-sm">-</span>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </div>

                        {/* Mobile Cards View */}
                        <div className="grid grid-cols-1 gap-4 md:hidden">
                            {filteredHistory.length === 0 ? (
                                <div className="text-center p-8 border rounded-md bg-card text-muted-foreground">
                                    No payment history found for {selectedYear}.
                                </div>
                            ) : (
                                filteredHistory.map((h, i) => (
                                    <div key={`mob-${h.month}-${h.year}-${i}`} className="flex flex-col p-4 border rounded-md bg-card gap-3">
                                        <div className="flex justify-between items-start">
                                            <h3 className="font-medium text-lg">
                                                {format(new Date(h.year, h.month - 1), 'MMMM yyyy')}
                                            </h3>
                                            <Badge variant={h.status === "PAID" ? "default" : h.status === "PARTIAL" ? "secondary" : "destructive"}>
                                                {h.status}
                                            </Badge>
                                        </div>
                                        
                                        <div className="grid grid-cols-3 gap-2 text-sm pt-2 border-t mt-1 text-center">
                                            <div>
                                                <div className="text-muted-foreground text-xs mb-1">Due</div>
                                                <div>₹{h.amountDue}</div>
                                            </div>
                                            <div>
                                                <div className="text-muted-foreground text-xs mb-1">Paid</div>
                                                <div className="text-green-600">₹{h.amountPaid}</div>
                                            </div>
                                            <div>
                                                <div className="text-muted-foreground text-xs mb-1">Balance</div>
                                                <div className="text-red-600 font-bold">
                                                    ₹{h.amountDue - h.amountPaid > 0 ? h.amountDue - h.amountPaid : 0}
                                                </div>
                                            </div>
                                        </div>
                                        
                                        <div className="flex justify-between items-center pt-3 border-t mt-1">
                                            <div>
                                                {h.receiptNo && (
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs text-muted-foreground font-mono">
                                                            Bk {Math.ceil(h.receiptNo / 50)}/Pg {h.receiptNo}
                                                        </span>
                                                        <ReceiptDialog 
                                                            payment={{
                                                                id: h.paymentId,
                                                                memberId: member.id,
                                                                member: member,
                                                                amountPaid: h.amountPaid,
                                                                month: h.month,
                                                                year: h.year,
                                                                paidAt: h.paidAt,
                                                                receiptNo: h.receiptNo
                                                            }} 
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                            <div>
                                                {h.status !== "PAID" && (
                                                    <PaymentDialog
                                                        memberId={member.id}
                                                        memberName={member.name}
                                                        monthlyAmount={h.amountDue}
                                                        currentPaid={h.amountPaid}
                                                        month={h.month}
                                                        year={h.year}
                                                        triggerText="Pay"
                                                        compact
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}
