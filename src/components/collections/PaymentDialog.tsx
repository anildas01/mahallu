"use client";

import { useState, useRef, useTransition } from "react";
import { recordPayment } from "@/actions/payment.actions";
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
import { useReactToPrint } from 'react-to-print';
import { Receipt } from "@/components/payments/Receipt";
import { Printer, Share2, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner"; // Assuming sonner is installed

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
    currentPaid,
    month,
    year,
    triggerText,
    compact
}: PaymentDialogProps) {
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState<'payment' | 'success'>('payment');
    const [lastPaymentAmount, setLastPaymentAmount] = useState(0);
    const [isPending, startTransition] = useTransition();

    const receiptRef = useRef<HTMLDivElement>(null);
    const handlePrint = async () => {
        if (!receiptRef.current) {
            toast.error("Receipt element not found");
            return;
        }

        const toastId = toast.loading("Generating PDF...");

        try {
            const html2canvas = (await import('html2canvas')).default;
            const jsPDF = (await import('jspdf')).default;

            // Temporarily unhide if needed (same logic as share)
            const parent = receiptRef.current.parentElement;
            let wasHidden = false;
            if (parent) {
                const style = window.getComputedStyle(parent);
                if (style.display === 'none' || parent.classList.contains('hidden')) {
                    parent.classList.remove('hidden');
                    parent.style.position = 'absolute';
                    parent.style.left = '-9999px';
                    parent.style.display = 'block';
                    wasHidden = true;
                }
            }

            const canvas = await html2canvas(receiptRef.current, {
                scale: 2,
                backgroundColor: '#ffffff',
            });

            // Restore hidden state
            if (wasHidden && parent) {
                parent.classList.add('hidden');
                parent.style.position = '';
                parent.style.left = '';
                parent.style.display = '';
            }

            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF({
                orientation: 'portrait',
                unit: 'mm',
                format: 'a4'
            });

            const imgProps = pdf.getImageProperties(imgData);
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;

            pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
            pdf.save(`receipt_${memberName}_${monthName}_${year}.pdf`);

            toast.dismiss(toastId);
            toast.success("PDF downloaded successfully!");

        } catch (error) {
            toast.dismiss(toastId);
            console.error("PDF generation error:", error);
            toast.error("Failed to generate PDF");
        }
    };
    // const handlePrint = () => {
    //     toast.error("Printing temporarily disabled for debugging");
    // };

    const due = monthlyAmount - currentPaid;
    const monthName = new Date(year, month - 1).toLocaleString('default', { month: 'long' });

    const handlePayment = (formData: FormData) => {
        startTransition(async () => {
            const amount = Number(formData.get("amount"));
            const remarks = formData.get("remarks")?.toString();

            try {
                await recordPayment(memberId, amount, month, year, remarks);
                setLastPaymentAmount(amount);
                setStep('success');
                // toast.success("Payment recorded successfully");
            } catch (error) {
                console.error(error);
                // toast.error("Failed to record payment");
            }
        });
    };

    const handleShare = async () => {
        // We need the receipt element to be visible to capture it
        // Since it's hidden in the success view (lines 177-188), we might need to temporarily show it or use the ref if it's rendered off-screen.
        // In the current code (lines 177-188), the Receipt component HAS the ref={receiptRef}, but it's inside a div with className="hidden".
        // html2canvas cannot capture hidden elements.
        // We need to unhide it temporarily or clone it.

        // Actually, looking at the code, in the success view (lines 159+), 
        // there is NO visible receipt! The visible one is only in the 'payment' step? No.
        // Wait, line 177 has <div className="hidden">...<Receipt ref={receiptRef}...>...</div>
        // Use a trick: make it visible but absolute positioned off-screen, OR clone the node.

        if (!receiptRef.current) {
            toast.error("Receipt element not found");
            return;
        }

        try {
            // Temporarily make it visible for capture (if hidden)
            const parent = receiptRef.current.parentElement;
            let wasHidden = false;
            if (parent && parent.classList.contains('hidden')) {
                parent.classList.remove('hidden');
                parent.style.position = 'absolute';
                parent.style.left = '-9999px';
                wasHidden = true;
            }

            const html2canvas = (await import('html2canvas')).default;
            const canvas = await html2canvas(receiptRef.current, {
                scale: 2, // Higher quality
                backgroundColor: '#ffffff',
                logging: false,
            });

            // Restore hidden state
            if (wasHidden && parent) {
                parent.classList.add('hidden');
                parent.style.position = '';
                parent.style.left = '';
            }

            canvas.toBlob(async (blob) => {
                if (!blob) return;

                const file = new File([blob], `receipt_${memberName}_${monthName}_${year}.png`, { type: 'image/png' });

                // Check if Web Share API is supported and can share files (Mobile)
                if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                    try {
                        await navigator.share({
                            files: [file],
                            title: 'Payment Receipt',
                            text: `Payment Receipt for ${memberName} - ${monthName} ${year}`,
                        });
                        toast.success("Shared successfully!");
                    } catch (error) {
                        console.error("Error sharing:", error);
                    }
                } else {
                    // Fallback for Desktop: Download the image and open WhatsApp
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.download = `receipt_${memberName}_${monthName}_${year}.png`;
                    link.href = url;
                    link.click();
                    URL.revokeObjectURL(url);

                    toast.success("Receipt image downloaded!");

                    const text = `Assalamu Alaikum ${memberName}, please find attached the receipt for ${monthName} ${year}.`;
                    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
                }
            }, 'image/png');

        } catch (error) {
            console.error("Error generating receipt image:", error);
            toast.error("Failed to generate receipt image");
        }
    };

    const resetDialog = (open: boolean) => {
        setOpen(open);
        if (!open) {
            setTimeout(() => setStep('payment'), 300); // Reset after close animation
        }
    }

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
            <DialogContent className="sm:max-w-[425px]">
                {step === 'payment' ? (
                    <form action={handlePayment}>
                        <DialogHeader>
                            <DialogTitle>Record Payment</DialogTitle>
                            <DialogDescription>
                                Collecting for {memberName} - {monthName} {year}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="grid gap-4 py-4">
                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">Monthly Fee:</span>
                                <span className="font-semibold">₹{monthlyAmount}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">Already Paid:</span>
                                <span className="font-semibold">₹{currentPaid}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm text-primary">
                                <span className="font-semibold">Balance Due:</span>
                                <span className="font-bold">₹{due}</span>
                            </div>

                            <div className="grid grid-cols-4 items-center gap-4 mt-2">
                                <Label htmlFor="amount" className="text-right">
                                    Amount
                                </Label>
                                <Input
                                    id="amount"
                                    name="amount"
                                    type="number"
                                    defaultValue={due}
                                    max={due}
                                    className="col-span-3"
                                    required
                                />
                            </div>
                            <div className="grid grid-cols-4 items-center gap-4">
                                <Label htmlFor="remarks" className="text-right">
                                    Remarks
                                </Label>
                                <Input
                                    id="remarks"
                                    name="remarks"
                                    placeholder="Optional"
                                    className="col-span-3"
                                />
                            </div>
                        </div>
                        <DialogFooter>
                            <Button type="submit" disabled={isPending}>
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Confirm Payment
                            </Button>
                        </DialogFooter>
                    </form>
                ) : (
                    <div className="flex flex-col items-center justify-center py-4 space-y-4">
                        <div className="h-16 w-16 bg-green-100 rounded-full flex items-center justify-center mb-2">
                            <CheckCircle2 className="h-10 w-10 text-green-600" />
                        </div>
                        <h2 className="text-2xl font-bold text-green-600">Payment Successful!</h2>
                        <p className="text-center text-muted-foreground">
                            Successfully collected ₹{lastPaymentAmount} from {memberName}.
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
                                amount={lastPaymentAmount}
                                month={month}
                                year={year}
                                date={new Date()}
                                id={`TXN-${Date.now().toString().slice(-6)}`}
                            />
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
