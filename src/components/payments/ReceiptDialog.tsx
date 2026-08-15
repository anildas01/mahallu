"use client";

import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Receipt } from "./Receipt";
import { FileText, Printer, Share2 } from "lucide-react";
import { toast } from "sonner";

interface ReceiptDialogProps {
    payment: any;
    triggerButton?: React.ReactNode;
}

export function ReceiptDialog({ payment, triggerButton }: ReceiptDialogProps) {
    const [open, setOpen] = useState(false);
    const receiptRef = useRef<HTMLDivElement>(null);

    const memberName = payment.member?.name || "Member";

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

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                {triggerButton || (
                    <Button variant="ghost" size="icon" title="View Receipt">
                        <FileText className="h-4 w-4" />
                    </Button>
                )}
            </DialogTrigger>
            <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-white/5 border-none shadow-none">
                <DialogHeader className="p-4 pb-0 bg-white sr-only">
                    <DialogTitle>Receipt</DialogTitle>
                </DialogHeader>
                
                {/* Visual rendering of the receipt (visible in dialog) */}
                <div className="flex justify-center p-4">
                    <div className="transform scale-[0.8] origin-top">
                        <Receipt
                            ref={receiptRef}
                            memberId={payment.memberId}
                            memberName={memberName}
                            amount={payment.amountPaid}
                            month={payment.month}
                            year={payment.year}
                            date={payment.paidAt ? new Date(payment.paidAt) : new Date()}
                            id={String(payment.id)}
                            receiptNo={payment.receiptNo}
                        />
                    </div>
                </div>

                <DialogFooter className="bg-white p-4 flex flex-col sm:flex-row gap-3 mt-0 rounded-b-lg">
                    <Button type="button" variant="outline" className="flex-1" onClick={handlePrint}>
                        <Printer className="mr-2 h-4 w-4" />
                        Download PDF
                    </Button>
                    <Button type="button" variant="secondary" className="flex-1" onClick={handleShare}>
                        <Share2 className="mr-2 h-4 w-4" />
                        Share Image
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
