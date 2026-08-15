"use client";

import { useState, useRef, useEffect, useTransition } from "react";
import { recordMultiplePayments, getMemberPendingAndFutureMonths, PendingMonthDetails, revalidateAllData } from "@/actions/payment.actions";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Receipt } from "@/components/payments/Receipt";
import { Printer, Share2, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

interface PaymentDialogProps {
    memberId: number;
    memberName: string;
    monthlyAmount: number;
    currentPaid: number;
    month: number;
    year: number;
    triggerText?: string;
    compact?: boolean;
}

export function PaymentDialog({
    memberId,
    memberName,
    monthlyAmount,
    currentPaid, // Not strictly used for the full list, but good for trigger state
    month,
    year,
    triggerText,
    compact
}: PaymentDialogProps) {
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState<'payment' | 'success'>('payment');
    const [isPending, startTransition] = useTransition();
    const [loadingData, setLoadingData] = useState(false);
    
    const [availableMonths, setAvailableMonths] = useState<PendingMonthDetails[]>([]);
    const [selectedPayments, setSelectedPayments] = useState<{ month: number; year: number; amount: number; isFuture: boolean }[]>([]);
    const [remarks, setRemarks] = useState("");
    const [isGpay, setIsGpay] = useState(false);
    const [receiptData, setReceiptData] = useState<{amount: number; count: number; date: Date; receiptNo?: number; bookNo?: number}>({ amount: 0, count: 0, date: new Date() });

    const receiptRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (open && step === 'payment') {
            setLoadingData(true);
            getMemberPendingAndFutureMonths(memberId).then(res => {
                setAvailableMonths(res);
                setLoadingData(false);
                
                // If opening this dialog for a specific month, default select it if it exists
                const target = res.find(m => m.month === month && m.year === year);
                if (target && !target.isFuture) { // Only auto-select if it's pending (not future)
                    setSelectedPayments([{ month, year, amount: target.balance, isFuture: target.isFuture }]);
                } else {
                    setSelectedPayments([]);
                }
            });
        }
    }, [open, memberId, month, year, step]);

    // Auto-trigger print when step changes to success
    useEffect(() => {
        if (step === 'success') {
            const timer = setTimeout(() => {
                handlePrint();
            }, 500);
            return () => clearTimeout(timer);
        }
    }, [step]);

    const toggleMonth = (m: PendingMonthDetails) => {
        setSelectedPayments(prev => {
            const exists = prev.find(p => p.month === m.month && p.year === m.year);
            if (exists) {
                return prev.filter(p => !(p.month === m.month && p.year === m.year));
            } else {
                return [...prev, { month: m.month, year: m.year, amount: m.balance, isFuture: m.isFuture }];
            }
        });
    };

    const updateAmount = (month: number, year: number, newAmount: number) => {
        setSelectedPayments(prev => 
            prev.map(p => (p.month === month && p.year === year) ? { ...p, amount: newAmount } : p)
        );
    };

    const totalAmount = selectedPayments.reduce((sum, p) => sum + p.amount, 0);

    const handlePayment = () => {
        if (selectedPayments.length === 0 || totalAmount <= 0) {
            toast.error("Please select at least one month and enter a valid amount.");
            return;
        }

        startTransition(async () => {
            try {
                const res = await recordMultiplePayments(memberId, selectedPayments, remarks, isGpay);
                const receiptNo = res.receiptNo || 2988;
                const bookNo = Math.ceil(receiptNo / 50);
                setReceiptData({ amount: totalAmount, count: selectedPayments.length, date: new Date(), receiptNo, bookNo });
                setStep('success');
            } catch (error) {
                console.error(error);
                toast.error("Failed to record payment");
            }
        });
    };

    const resetDialog = (isOpen: boolean) => {
        setOpen(isOpen);
        if (!isOpen) {
            if (step === 'success') {
                revalidateAllData();
            }
            setTimeout(() => {
                setStep('payment');
                setSelectedPayments([]);
                setRemarks("");
                setIsGpay(false);
            }, 300);
        }
    }

    const pendingList = availableMonths.filter(m => !m.isFuture);
    const futureList = availableMonths.filter(m => m.isFuture);
    
    // Derived selected future months for the dropdown exclusion
    const selectedFuture = selectedPayments.filter(p => p.isFuture);

    // To add a future month:
    const addFutureMonth = () => {
        // Find the first future month that is NOT selected yet
        const nextFuture = futureList.find(f => !selectedPayments.some(sp => sp.month === f.month && sp.year === f.year));
        if (nextFuture) {
            setSelectedPayments(prev => [...prev, { month: nextFuture.month, year: nextFuture.year, amount: nextFuture.balance, isFuture: true }]);
        } else {
            toast.info("No more advance months available to select.");
        }
    };

    // --- PDF/Share logic ---
    const handlePrint = async () => {
        const receiptNode = receiptRef.current;
        if (!receiptNode) return toast.error("Receipt element not found");
        const parent = receiptNode.parentElement;
        
        const toastId = toast.loading("Generating PDF...");
        try {
            const htmlToImage = await import('html-to-image');
            const jsPDF = (await import('jspdf')).default;
            
            let wasHidden = false;
            if (parent && (parent.style.display === 'none' || parent.classList.contains('hidden'))) {
                parent.classList.remove('hidden');
                parent.style.position = 'absolute';
                parent.style.left = '-9999px';
                parent.style.display = 'block';
                wasHidden = true;
                
                // Allow browser to perform layout pass before capturing
                await new Promise(resolve => setTimeout(resolve, 150));
            }

            const imgData = await htmlToImage.toPng(receiptNode, { 
                pixelRatio: 2, 
                backgroundColor: '#ffffff'
            });
            
            if (wasHidden && parent) {
                parent.classList.add('hidden');
                parent.style.position = '';
                parent.style.left = '';
                parent.style.display = '';
            }

            const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
            const imgProps = pdf.getImageProperties(imgData);
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;

            pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
            pdf.save(`receipt_${memberName}_${Date.now()}.pdf`);

            toast.dismiss(toastId);
            toast.success("PDF downloaded successfully!");
        } catch (error) {
            toast.dismiss(toastId);
            console.error(error);
            toast.error("Failed to generate PDF");
        }
    };

    const handleShare = async () => {
        const receiptNode = receiptRef.current;
        if (!receiptNode) return toast.error("Receipt element not found");
        const parent = receiptNode.parentElement;
        
        try {
            let wasHidden = false;
            if (parent && parent.classList.contains('hidden')) {
                parent.classList.remove('hidden');
                parent.style.position = 'absolute';
                parent.style.left = '-9999px';
                wasHidden = true;
                
                // Allow browser to perform layout pass before capturing
                await new Promise(resolve => setTimeout(resolve, 150));
            }

            const htmlToImage = await import('html-to-image');
            const blob = await htmlToImage.toBlob(receiptNode, { 
                pixelRatio: 2, 
                backgroundColor: '#ffffff'
            });

            if (wasHidden && parent) {
                parent.classList.add('hidden');
                parent.style.position = '';
                parent.style.left = '';
            }

            if (!blob) return;
            const file = new File([blob], `receipt_${memberName}_${Date.now()}.png`, { type: 'image/png' });
            if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({ files: [file], title: 'Payment Receipt', text: `Payment Receipt for ${memberName}` });
                    toast.success("Shared successfully!");
                } catch (error) { console.error(error); }
            } else {
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.download = `receipt_${memberName}_${Date.now()}.png`;
                link.href = url;
                link.click();
                URL.revokeObjectURL(url);
                toast.success("Receipt image downloaded!");
                const text = `Assalamu Alaikum ${memberName}, please find attached your receipt.`;
                window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
            }
        } catch (error) {
            console.error(error);
            toast.error("Failed to generate receipt image");
        }
    };

    const getMonthName = (m: number, y: number) => {
        return `${new Date(y, m - 1).toLocaleString('default', { month: 'short' })} ${y}`;
    };

    const due = monthlyAmount - currentPaid;

    return (
        <Dialog open={open} onOpenChange={resetDialog}>
            <DialogTrigger asChild>
                <Button
                    size={compact ? "sm" : "default"}
                    variant={due <= 0 ? "outline" : "default"}
                    disabled={due <= 0}
                    className={compact ? "h-8 px-2" : ""}
                >
                    {triggerText || (due <= 0 ? "Paid" : "Pay")}
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[500px]">
                {step === 'payment' ? (
                    <>
                        <DialogHeader>
                            <DialogTitle>Record Payment</DialogTitle>
                            <DialogDescription>
                                Collecting for {memberName}
                            </DialogDescription>
                        </DialogHeader>

                        {loadingData ? (
                            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
                        ) : (
                            <div className="grid gap-4 py-4">
                                <div className="flex flex-col gap-2">
                                    <Label>Pending Months</Label>
                                    <ScrollArea className="h-[200px] w-full rounded-md border p-4">
                                        {pendingList.length === 0 ? (
                                            <div className="text-sm text-muted-foreground text-center py-4">No pending dues!</div>
                                        ) : (
                                            <div className="space-y-4">
                                                {pendingList.map(pm => {
                                                    const isSelected = selectedPayments.some(s => s.month === pm.month && s.year === pm.year);
                                                    const selectedData = selectedPayments.find(s => s.month === pm.month && s.year === pm.year);
                                                    
                                                    return (
                                                        <div key={`${pm.month}-${pm.year}`} className="flex items-center gap-3">
                                                            <Checkbox 
                                                                id={`pm-${pm.month}-${pm.year}`}
                                                                checked={isSelected}
                                                                onCheckedChange={() => toggleMonth(pm)}
                                                            />
                                                            <div className="flex flex-1 items-center justify-between">
                                                                <Label htmlFor={`pm-${pm.month}-${pm.year}`} className="cursor-pointer font-medium">
                                                                    {getMonthName(pm.month, pm.year)}
                                                                </Label>
                                                                {isSelected ? (
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-xs text-muted-foreground">Amount:</span>
                                                                        <Input 
                                                                            type="number" 
                                                                            className="h-8 w-20 text-right"
                                                                            value={selectedData?.amount || 0}
                                                                            onChange={(e) => updateAmount(pm.month, pm.year, Number(e.target.value))}
                                                                            max={pm.balance}
                                                                        />
                                                                    </div>
                                                                ) : (
                                                                    <span className="text-sm text-red-500 font-semibold">₹{pm.balance} due</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </ScrollArea>
                                </div>

                                <div className="flex flex-col gap-2">
                                    <div className="flex items-center justify-between">
                                        <Label>Advance Payments</Label>
                                        <Button variant="outline" size="sm" onClick={addFutureMonth} className="h-7 text-xs">
                                            <Plus className="h-3 w-3 mr-1" /> Add Advance
                                        </Button>
                                    </div>
                                    
                                    {selectedFuture.length > 0 && (
                                        <ScrollArea className="h-[120px] w-full rounded-md border p-3 bg-muted/30">
                                            <div className="space-y-3">
                                                {selectedFuture.map(fm => (
                                                    <div key={`fm-${fm.month}-${fm.year}`} className="flex items-center justify-between">
                                                        <span className="font-medium text-sm">{getMonthName(fm.month, fm.year)}</span>
                                                        <div className="flex items-center gap-2">
                                                            <Input 
                                                                type="number" 
                                                                className="h-8 w-20 text-right"
                                                                value={fm.amount}
                                                                onChange={(e) => updateAmount(fm.month, fm.year, Number(e.target.value))}
                                                            />
                                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => {
                                                                setSelectedPayments(prev => prev.filter(p => !(p.month === fm.month && p.year === fm.year)));
                                                            }}>
                                                                <Trash2 className="h-4 w-4" />
                                                            </Button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </ScrollArea>
                                    )}
                                </div>

                                <div className="flex items-center justify-between text-sm pt-2 border-t mt-2">
                                    <span className="font-semibold text-muted-foreground">Total Selected ({selectedPayments.length} months)</span>
                                    <span className="text-lg font-bold text-primary">₹{totalAmount}</span>
                                </div>

                                <div className="grid grid-cols-4 items-center gap-4 mt-2">
                                    <Label htmlFor="remarks" className="text-right">
                                        Remarks
                                    </Label>
                                    <Input
                                        id="remarks"
                                        value={remarks}
                                        onChange={(e) => setRemarks(e.target.value)}
                                        placeholder="Optional"
                                        className="col-span-3"
                                    />
                                </div>
                                <div className="flex items-center space-x-2 mt-2 pt-2 border-t">
                                    <Checkbox 
                                        id="gpay" 
                                        checked={isGpay} 
                                        onCheckedChange={(checked) => setIsGpay(checked === true)} 
                                    />
                                    <Label htmlFor="gpay" className="cursor-pointer font-medium">
                                        Paid via GPay
                                    </Label>
                                </div>
                            </div>
                        )}

                        <DialogFooter>
                            <Button onClick={handlePayment} disabled={isPending || totalAmount <= 0}>
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Confirm Payment
                            </Button>
                        </DialogFooter>
                    </>
                ) : (
                    <div className="flex flex-col items-center justify-center py-4 space-y-4">
                        <div className="h-16 w-16 bg-green-100 rounded-full flex items-center justify-center mb-2">
                            <CheckCircle2 className="h-10 w-10 text-green-600" />
                        </div>
                        <h2 className="text-2xl font-bold text-green-600">Payment Successful!</h2>
                        <p className="text-center text-muted-foreground">
                            Successfully collected ₹{receiptData.amount} for {receiptData.count} month(s) from {memberName}.
                        </p>

                        <div className="flex gap-3 w-full mt-6">
                            <Button variant="outline" className="flex-1 gap-2" onClick={handlePrint}>
                                <Printer className="h-4 w-4" /> Download PDF
                            </Button>
                            <Button variant="secondary" className="flex-1 gap-2" onClick={handleShare}>
                                <Share2 className="h-4 w-4" /> Share Image
                            </Button>
                        </div>

                        <div className="hidden">
                            <Receipt
                                ref={receiptRef}
                                memberId={memberId}
                                memberName={memberName}
                                amount={receiptData.amount}
                                months={selectedPayments} // New prop for Receipt
                                date={receiptData.date}
                                id={`TXN-${Date.now().toString().slice(-6)}`}
                                receiptNo={receiptData.receiptNo}
                                bookNo={receiptData.bookNo}
                            />
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
