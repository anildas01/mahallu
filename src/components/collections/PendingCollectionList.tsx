"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Search, Share2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PaymentDialog } from "./PaymentDialog";
import { CollectionPendingMember } from "@/actions/payment.actions";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface PendingCollectionListProps {
    data: CollectionPendingMember[];
}

export function PendingCollectionList({ data }: PendingCollectionListProps) {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const { replace } = useRouter();

    function handleSearch(term: string) {
        const params = new URLSearchParams(searchParams);
        if (term) {
            params.set("query", term);
        } else {
            params.delete("query");
        }
        replace(`${pathname}?${params.toString()}`);
    }

    function handleFilterChange(key: string, value: string) {
        const params = new URLSearchParams(searchParams);
        if (value) {
            params.set(key, value);
        } else {
            params.delete(key);
        }
        replace(`${pathname}?${params.toString()}`);
    }

    const months = [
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

    const currentYear = new Date().getFullYear();
    const years = Array.from({ length: 5 }, (_, i) => String(currentYear - 2 + i));

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 justify-between">
                <div className="relative max-w-sm flex-1">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search member..."
                        className="pl-9"
                        defaultValue={searchParams.get("query")?.toString()}
                        onChange={(e) => handleSearch(e.target.value)}
                    />
                </div>
                <div className="flex gap-2">
                    <Select
                        value={searchParams.get("month") || String(new Date().getMonth() + 1)}
                        onValueChange={(val) => handleFilterChange("month", val)}
                    >
                        <SelectTrigger className="w-[140px]">
                            <SelectValue placeholder="All Months" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Months</SelectItem>
                            {months.map((m) => (
                                <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        value={searchParams.get("year") || String(new Date().getFullYear())}
                        onValueChange={(val) => handleFilterChange("year", val)}
                    >
                        <SelectTrigger className="w-[100px]">
                            <SelectValue placeholder="All Years" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Years</SelectItem>
                            {years.map((y) => (
                                <SelectItem key={y} value={y}>{y}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {/* Desktop View */}
            <div className="hidden md:block">
                <Card>
                    <CardContent className="p-0 overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Member</TableHead>
                                    <TableHead className="text-center">House</TableHead>
                                    <TableHead className="text-center">Phone</TableHead>
                                    <TableHead className="text-right">Total Due</TableHead>
                                    <TableHead className="text-center">Pending Month</TableHead>
                                    <TableHead className="text-center">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {data.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                            No pending collections found.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    data.map((member) => (
                                        <TableRow key={member.memberId}>
                                            <TableCell className="font-medium align-middle py-4">{member.name}</TableCell>
                                            <TableCell className="text-left align-middle py-4 max-w-[150px] truncate" title={member.houseName || ""}>
                                                {member.houseName}
                                            </TableCell>
                                            <TableCell className="text-center align-middle py-4">{member.phone || "-"}</TableCell>
                                            <TableCell className="text-right font-bold text-red-600 align-middle py-4">
                                                ₹{member.totalPendingAmount}
                                            </TableCell>
                                            <TableCell className="align-middle py-4 text-center">
                                                <div className="flex flex-wrap gap-1 justify-center max-w-[200px] mx-auto">
                                                    {member.pendingMonths.map((item) => {
                                                        const monthName = new Date(item.year, item.month - 1).toLocaleString('default', { month: 'short', year: '2-digit' });
                                                        return (
                                                            <Badge variant="outline" key={`${item.month}-${item.year}`} className="text-xs font-normal whitespace-nowrap">
                                                                {monthName}
                                                            </Badge>
                                                        );
                                                    })}
                                                </div>
                                            </TableCell>
                                            <TableCell className="align-middle py-4 text-center">
                                                <div className="flex items-center justify-center gap-2">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100"
                                                        title="Send WhatsApp Reminder"
                                                        onClick={() => {
                                                            const text = `Assalamu Alaikum ${member.name}, checking in regarding your pending Mahallu Fund dues of ₹${member.totalPendingAmount}. Jazakallah Khair.`;
                                                            window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
                                                        }}
                                                    >
                                                        <Share2 className="h-4 w-4" />
                                                    </Button>
                                                    <PaymentDialog
                                                        memberId={member.memberId}
                                                        memberName={member.name}
                                                        monthlyAmount={member.pendingMonths[0]?.amount || 0}
                                                        currentPaid={0}
                                                        month={member.pendingMonths[0]?.month || new Date().getMonth() + 1}
                                                        year={member.pendingMonths[0]?.year || new Date().getFullYear()}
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
                    </CardContent>
                </Card>
            </div>

            {/* Mobile View */}
            <div className="grid grid-cols-1 gap-4 md:hidden">
                {data.length === 0 ? (
                    <div className="text-center p-4 text-muted-foreground border rounded-md bg-card">
                        No pending collections found.
                    </div>
                ) : (
                    data.map((member) => (
                        <div key={member.memberId} className="flex flex-col p-4 border rounded-md bg-card gap-4">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="font-medium text-lg">{member.name}</h3>
                                    <p className="text-sm text-muted-foreground">{member.houseName || "No house info"}</p>
                                </div>
                                <div className="text-right">
                                    <span className="font-bold text-red-600 text-lg">₹{member.totalPendingAmount}</span>
                                    <p className="text-xs text-muted-foreground">Total Due</p>
                                </div>
                            </div>
                            
                            <div className="space-y-3 pt-3 border-t">
                                <div className="flex flex-col gap-2">
                                    <p className="text-sm font-medium">Pending Months:</p>
                                    <div className="flex flex-wrap gap-1">
                                        {member.pendingMonths.map((item) => {
                                            const monthName = new Date(item.year, item.month - 1).toLocaleString('default', { month: 'short', year: '2-digit' });
                                            return (
                                                <Badge variant="outline" key={`${item.month}-${item.year}`} className="text-xs font-normal">
                                                    {monthName}
                                                </Badge>
                                            );
                                        })}
                                    </div>
                                </div>
                                <div className="flex items-center justify-end gap-2 pt-2 border-t">
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100"
                                        onClick={() => {
                                            const text = `Assalamu Alaikum ${member.name}, checking in regarding your pending Mahallu Fund dues of ₹${member.totalPendingAmount}. Jazakallah Khair.`;
                                            window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
                                        }}
                                    >
                                        <Share2 className="h-4 w-4" />
                                    </Button>
                                    <PaymentDialog
                                        memberId={member.memberId}
                                        memberName={member.name}
                                        monthlyAmount={member.pendingMonths[0]?.amount || 0}
                                        currentPaid={0}
                                        month={member.pendingMonths[0]?.month || new Date().getMonth() + 1}
                                        year={member.pendingMonths[0]?.year || new Date().getFullYear()}
                                        triggerText="Pay"
                                        compact
                                    />
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
