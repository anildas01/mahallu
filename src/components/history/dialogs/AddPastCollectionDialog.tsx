"use client";

import { useTransition, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { addHistoricalPayment } from "@/actions/payment.actions";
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Member } from "@prisma/client";

const formSchema = z.object({
    memberId: z.string().min(1, { message: "Please select a member." }),
    month: z.string().min(1, { message: "Please select a month." }),
    year: z.string().min(4, { message: "Year is required." }),
    amount: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
        message: "Amount must be a positive number.",
    }),
    paidAt: z.string().min(1, { message: "Please provide a date." }),
    remarks: z.string().optional(),
});

const MONTHS = [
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

export function AddPastCollectionDialog({ members }: { members: Member[] }) {
    const [open, setOpen] = useState(false);
    const [isPending, startTransition] = useTransition();

    const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            memberId: "",
            month: "",
            year: new Date().getFullYear().toString(),
            amount: "",
            paidAt: new Date().toISOString().split('T')[0],
            remarks: "",
        },
    });

    const memberId = watch("memberId");
    const month = watch("month");

    // Automatically set amount based on selected member
    const handleMemberChange = (val: string) => {
        setValue("memberId", val);
        const member = members.find(m => m.id.toString() === val);
        if (member) {
            setValue("amount", member.monthlyAmount.toString());
        }
    };

    const onSubmit = (values: z.infer<typeof formSchema>) => {
        startTransition(async () => {
            const result = await addHistoricalPayment(
                Number(values.memberId),
                Number(values.amount),
                Number(values.month),
                Number(values.year),
                new Date(values.paidAt),
                values.remarks
            );

            if (result.success) {
                setOpen(false);
                reset();
                toast.success("Historical payment added successfully");
            } else {
                toast.error(result.error || "Failed to add payment");
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button className="gap-2">
                    <Plus className="h-4 w-4" /> Add Past Collection
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle>Record Past Collection</DialogTitle>
                    <DialogDescription>
                        Manually enter a payment that was collected in the past.
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="member">Member</Label>
                        <Select onValueChange={handleMemberChange} value={memberId}>
                            <SelectTrigger className="w-full max-w-[375px] [&>span]:truncate">
                                <SelectValue placeholder="Select member" />
                            </SelectTrigger>
                            <SelectContent>
                                {members.map(m => (
                                    <SelectItem key={m.id} value={m.id.toString()}>
                                        <div className="truncate max-w-[300px]">
                                            {m.name} {m.houseName ? `(${m.houseName})` : ''}
                                        </div>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {errors.memberId && <p className="text-sm text-red-500">{errors.memberId.message}</p>}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="month">Month</Label>
                            <Select onValueChange={(val) => setValue("month", val)} value={month}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Month" />
                                </SelectTrigger>
                                <SelectContent>
                                    {MONTHS.map(m => (
                                        <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {errors.month && <p className="text-sm text-red-500">{errors.month.message}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="year">Year</Label>
                            <Input id="year" type="number" placeholder="2023" {...register("year")} />
                            {errors.year && <p className="text-sm text-red-500">{errors.year.message}</p>}
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="amount">Amount (₹)</Label>
                            <Input id="amount" type="number" placeholder="500" {...register("amount")} />
                            {errors.amount && <p className="text-sm text-red-500">{errors.amount.message}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="paidAt">Date Paid</Label>
                            <Input id="paidAt" type="date" {...register("paidAt")} />
                            {errors.paidAt && <p className="text-sm text-red-500">{errors.paidAt.message}</p>}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="remarks">Remarks (Optional)</Label>
                        <Textarea id="remarks" placeholder="Additional details..." {...register("remarks")} />
                    </div>

                    <DialogFooter>
                        <Button type="submit" disabled={isPending}>
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Save Collection
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
