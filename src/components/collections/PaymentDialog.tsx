"use client";

import { useState } from "react";
import { recordPayment } from "@/actions/payment.actions"; // Assuming this exists now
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
import { Badge } from "@/components/ui/badge";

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
    const due = monthlyAmount - currentPaid;
    const monthName = new Date(year, month - 1).toLocaleString('default', { month: 'long' });

    return (
        <Dialog open={open} onOpenChange={setOpen}>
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
                <form action={async (formData) => {
                    const amount = Number(formData.get("amount"));
                    const remarks = formData.get("remarks")?.toString();
                    await recordPayment(memberId, amount, month, year, remarks);
                    setOpen(false);
                }}>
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
                        <Button type="submit">Confirm Payment</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
