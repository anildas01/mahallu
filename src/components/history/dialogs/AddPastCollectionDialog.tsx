"use client";

import { useTransition, useState } from "react";
import { useForm, useFieldArray, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { addBulkHistoricalPayments } from "@/actions/payment.actions";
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
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Loader2, Check, ChevronsUpDown } from "lucide-react";
import { toast } from "sonner";
import { Member } from "@prisma/client";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";

const itemSchema = z.object({
    month: z.number(),
    year: z.number(),
    isPaid: z.boolean(),
    amount: z.string(),
    paidAt: z.string()
});

const formSchema = z.object({
    memberId: z.string().min(1, { message: "Please select a member." }),
    items: z.array(itemSchema)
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
    const [comboboxOpen, setComboboxOpen] = useState(false);
    const [isPending, startTransition] = useTransition();

    // Setup state for "Start Month/Year" selection
    const [startMonth, setStartMonth] = useState("");
    const [startYear, setStartYear] = useState(new Date().getFullYear().toString());
    const [listGenerated, setListGenerated] = useState(false);
    const [isGpay, setIsGpay] = useState(false);

    const { register, handleSubmit, reset, setValue, watch, control, formState: { errors } } = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            memberId: "",
            items: []
        },
    });

    const { fields, append, remove } = useFieldArray({
        control,
        name: "items"
    });

    const memberId = watch("memberId");

    const handleMemberChange = (val: string) => {
        setValue("memberId", val);
        // Reset list when member changes so they don't apply wrong amounts
        setListGenerated(false);
        remove();
    };

    const handleGenerateList = () => {
        if (!memberId) {
            toast.error("Please select a member first");
            return;
        }
        if (!startMonth || !startYear) {
            toast.error("Please select a starting month and year");
            return;
        }

        const member = members.find(m => m.id.toString() === memberId);
        if (!member) return;

        remove(); // Clear existing

        const sYear = parseInt(startYear);
        const sMonth = parseInt(startMonth);

        const currentDate = new Date();
        const currentYear = currentDate.getFullYear();
        const currentMonth = currentDate.getMonth() + 1;

        if (sYear > currentYear || (sYear === currentYear && sMonth > currentMonth)) {
            toast.error("Start date cannot be in the future");
            return;
        }

        // Generate months from start up to current
        let iterY = sYear;
        let iterM = sMonth;
        const todayStr = currentDate.toISOString().split('T')[0];

        const newItems = [];
        while (iterY < currentYear || (iterY === currentYear && iterM <= currentMonth)) {
            newItems.push({
                month: iterM,
                year: iterY,
                isPaid: true,
                amount: member.monthlyAmount.toString(),
                paidAt: todayStr
            });
            iterM++;
            if (iterM > 12) {
                iterM = 1;
                iterY++;
            }
        }

        append(newItems);
        setListGenerated(true);
    };

    const onSubmit = (values: z.infer<typeof formSchema>) => {
        if (values.items.length === 0) {
            toast.error("Please generate and fill the list first");
            return;
        }

        startTransition(async () => {
            const payload = values.items.map(item => ({
                month: item.month,
                year: item.year,
                amount: Number(item.amount || 0),
                isPaid: item.isPaid,
                paidAt: item.isPaid ? new Date(item.paidAt) : null
            }));

            const result = await addBulkHistoricalPayments(Number(values.memberId), payload, isGpay);

            if (result.success) {
                setOpen(false);
                reset();
                setListGenerated(false);
                setStartMonth("");
                setIsGpay(false);
                toast.success("Historical payments added successfully");
            } else {
                toast.error(result.error || "Failed to add payments");
            }
        });
    };

    const handleOpenChange = (newOpen: boolean) => {
        setOpen(newOpen);
        if (!newOpen) {
            // Wait for animation to finish before resetting
            setTimeout(() => {
                reset();
                setListGenerated(false);
                setStartMonth("");
                setStartYear(new Date().getFullYear().toString());
            }, 300);
        }
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger asChild>
                <Button className="gap-2">
                    <Plus className="h-4 w-4" /> Add Past Collection
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[700px] max-h-[90vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Record Past Collection (Bulk)</DialogTitle>
                    <DialogDescription>
                    
                    </DialogDescription>
                </DialogHeader>
                <div className="flex-1 min-h-0 overflow-y-auto pr-2">
                    <div className="flex flex-col gap-4 py-2">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-end w-full shrink-0">
                        <div className="space-y-2 flex-1 min-w-0">
                            <Label htmlFor="member">Member</Label>
                            <Popover open={comboboxOpen} onOpenChange={setComboboxOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        role="combobox"
                                        aria-expanded={comboboxOpen}
                                        className="w-full justify-between font-normal overflow-hidden"
                                    >
                                        <span className="truncate">
                                            {memberId
                                                ? (() => {
                                                    const m = members.find((member) => member.id.toString() === memberId);
                                                    return m ? `${m.name} ${m.houseName ? `(${m.houseName})` : ''}` : "Select member";
                                                })()
                                                : "Select member"}
                                        </span>
                                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-[300px] sm:w-[400px] p-0" align="start">
                                    <Command>
                                        <CommandInput placeholder="Search by name or phone..." />
                                        <CommandList>
                                            <CommandEmpty>No member found.</CommandEmpty>
                                            <CommandGroup>
                                                {members.map((m) => (
                                                    <CommandItem
                                                        key={m.id}
                                                        value={`${m.id}|${m.name}|${m.phone || ''}|${m.houseName || ''}`}
                                                        onSelect={(currentValue) => {
                                                            const id = currentValue.split('|')[0];
                                                            handleMemberChange(id);
                                                            setComboboxOpen(false);
                                                        }}
                                                    >
                                                        <Check
                                                            className={cn(
                                                                "mr-2 h-4 w-4 shrink-0",
                                                                memberId === m.id.toString() ? "opacity-100" : "opacity-0"
                                                            )}
                                                        />
                                                        <div className="flex flex-col truncate">
                                                            <span className="truncate">{m.name} {m.houseName ? `(${m.houseName})` : ''}</span>
                                                            {m.phone && <span className="text-xs text-muted-foreground">{m.phone}</span>}
                                                        </div>
                                                    </CommandItem>
                                                ))}
                                            </CommandGroup>
                                        </CommandList>
                                    </Command>
                                </PopoverContent>
                            </Popover>
                            {errors.memberId && <p className="text-sm text-red-500">{errors.memberId.message}</p>}
                        </div>

                        <div className="space-y-2 w-full sm:w-[140px] shrink-0">
                            <Label>Start Month</Label>
                            <Select onValueChange={setStartMonth} value={startMonth}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Month" />
                                </SelectTrigger>
                                <SelectContent>
                                    {MONTHS.map(m => (
                                        <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2 w-full sm:w-[100px] shrink-0">
                            <Label>Start Year</Label>
                            <Input
                                type="number"
                                value={startYear}
                                onChange={(e) => setStartYear(e.target.value)}
                            />
                        </div>
                        <Button type="button" variant="secondary" onClick={handleGenerateList} className="w-full sm:w-auto shrink-0">
                            Generate
                        </Button>
                    </div>

                    {listGenerated && fields.length > 0 && (
                        <form id="bulk-history-form" onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
                            <div className="border rounded-md bg-muted/20">
                                <div className="hidden md:grid grid-cols-12 gap-2 p-3 font-medium text-sm border-b bg-muted/50">
                                    <div className="col-span-3">Month</div>
                                    <div className="col-span-2 text-center">Paid?</div>
                                    <div className="col-span-3">Amount (₹)</div>
                                    <div className="col-span-4">Date</div>
                                </div>
                                <div className="p-3">
                                    <div className="space-y-3">
                                        {fields.map((field, index) => {
                                            const monthLabel = MONTHS.find(m => m.value === String(field.month))?.label;
                                            const isPaid = watch(`items.${index}.isPaid`);

                                            return (
                                                <div key={field.id} className="flex flex-col md:grid md:grid-cols-12 gap-3 md:gap-2 items-start md:items-center p-3 md:p-0 border rounded-md md:border-0 bg-card md:bg-transparent">
                                                    <div className="flex items-center justify-between w-full md:col-span-3 md:block">
                                                        <span className="font-medium text-sm">
                                                            {monthLabel?.slice(0, 3)} {field.year}
                                                        </span>
                                                        <div className="md:hidden flex items-center gap-2">
                                                            <span className="text-xs text-muted-foreground font-medium">Paid?</span>
                                                            <Controller
                                                                name={`items.${index}.isPaid`}
                                                                control={control}
                                                                render={({ field: switchField }) => (
                                                                    <Switch
                                                                        checked={switchField.value}
                                                                        onCheckedChange={switchField.onChange}
                                                                    />
                                                                )}
                                                            />
                                                        </div>
                                                    </div>
                                                    
                                                    <div className="hidden md:flex md:col-span-2 justify-center">
                                                        <Controller
                                                            name={`items.${index}.isPaid`}
                                                            control={control}
                                                            render={({ field: switchField }) => (
                                                                <Switch
                                                                    checked={switchField.value}
                                                                    onCheckedChange={switchField.onChange}
                                                                />
                                                            )}
                                                        />
                                                    </div>
                                                    
                                                    <div className="w-full md:col-span-3 flex flex-col md:block gap-1">
                                                        <span className="md:hidden text-xs text-muted-foreground font-medium">Amount (₹)</span>
                                                        <Input
                                                            type="number"
                                                            {...register(`items.${index}.amount`)}
                                                            disabled={!isPaid}
                                                            className="h-8 w-full"
                                                        />
                                                    </div>
                                                    
                                                    <div className="w-full md:col-span-4 flex flex-col md:block gap-1">
                                                        <span className="md:hidden text-xs text-muted-foreground font-medium">Date</span>
                                                        <Input
                                                            type="date"
                                                            {...register(`items.${index}.paidAt`)}
                                                            disabled={!isPaid}
                                                            className="h-8 w-full"
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </form>
                    )}
                    </div>
                </div>
                <DialogFooter className="flex sm:justify-between items-center w-full">
                    <div className="flex items-center space-x-2 w-full sm:w-auto mb-4 sm:mb-0">
                        {listGenerated && fields.length > 0 && (
                            <>
                                <Checkbox
                                    id="bulk-gpay"
                                    checked={isGpay}
                                    onCheckedChange={(checked) => setIsGpay(checked === true)}
                                />
                                <Label htmlFor="bulk-gpay" className="cursor-pointer font-medium">
                                    All Paid via GPay
                                </Label>
                            </>
                        )}
                    </div>
                    <Button
                        type="submit"
                        form="bulk-history-form"
                        disabled={isPending || !listGenerated || fields.length === 0}
                    >
                        {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Save All Collections
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
