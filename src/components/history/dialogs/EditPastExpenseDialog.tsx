"use client";

import { useTransition, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { updateExpense, deleteExpense } from "@/actions/expense.actions";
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
import { Edit2, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Expense } from "@prisma/client";

const formSchema = z.object({
    title: z.string().min(2, { message: "Title must be at least 2 characters." }),
    amount: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
        message: "Amount must be a positive number.",
    }),
    category: z.string().min(1, { message: "Please select a category." }),
    description: z.string().optional(),
    date: z.string().min(1, { message: "Please select a date." }),
});

export function EditPastExpenseDialog({ expense }: { expense: Expense }) {
    const [open, setOpen] = useState(false);
    const [isPending, startTransition] = useTransition();

    const { register, handleSubmit, setValue, watch, formState: { errors } } = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            title: expense.title,
            amount: expense.amount.toString(),
            category: expense.category,
            description: expense.description || "",
            date: new Date(expense.date).toISOString().split('T')[0],
        },
    });

    const category = watch("category");

    const onSubmit = (values: z.infer<typeof formSchema>) => {
        startTransition(async () => {
            const result = await updateExpense(expense.id, {
                title: values.title,
                amount: Number(values.amount),
                category: values.category,
                description: values.description,
                date: new Date(values.date),
            });

            if (result.success) {
                setOpen(false);
                toast.success("Historical expense updated");
            } else {
                toast.error("Failed to update expense");
            }
        });
    };

    const handleDelete = () => {
        if (!confirm("Are you sure you want to delete this expense?")) return;
        
        startTransition(async () => {
            const result = await deleteExpense(expense.id);
            if (result.success) {
                setOpen(false);
                toast.success("Historical expense deleted");
            } else {
                toast.error("Failed to delete expense");
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="icon">
                    <Edit2 className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle>Edit Historical Expense</DialogTitle>
                    <DialogDescription>
                        Modify a payment or expenditure from the past.
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="title">Title</Label>
                        <Input id="title" placeholder="e.g. Imam Salary" {...register("title")} />
                        {errors.title && <p className="text-sm text-red-500">{errors.title.message}</p>}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="amount">Amount (₹)</Label>
                            <Input id="amount" type="number" placeholder="5000" {...register("amount")} />
                            {errors.amount && <p className="text-sm text-red-500">{errors.amount.message}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="date">Date</Label>
                            <Input id="date" type="date" {...register("date")} />
                            {errors.date && <p className="text-sm text-red-500">{errors.date.message}</p>}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="category">Category</Label>
                        <Select onValueChange={(val) => setValue("category", val)} value={category}>
                            <SelectTrigger>
                                <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="Salary">Salary</SelectItem>
                                <SelectItem value="Maintenance">Maintenance</SelectItem>
                                <SelectItem value="Electricity">Electricity</SelectItem>
                                <SelectItem value="Charity">Charity</SelectItem>
                                <SelectItem value="Event">Event</SelectItem>
                                <SelectItem value="Other">Other</SelectItem>
                            </SelectContent>
                        </Select>
                        {errors.category && <p className="text-sm text-red-500">{errors.category.message}</p>}
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="description">Description (Optional)</Label>
                        <Textarea id="description" placeholder="Additional details..." {...register("description")} />
                    </div>

                    <DialogFooter className="flex justify-between w-full sm:justify-between items-center">
                        <Button type="button" variant="destructive" size="icon" onClick={handleDelete} disabled={isPending}>
                            <Trash2 className="h-4 w-4" />
                        </Button>
                        <Button type="submit" disabled={isPending}>
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Update Expense
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
