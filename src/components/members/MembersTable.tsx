"use client";

import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { Member } from "@prisma/client";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search } from "lucide-react";
import { EditMemberDialog } from "./EditMemberDialog";
import { DeleteMemberDialog } from "./DeleteMemberDialog";
import { MemberDetailSheet } from "./MemberDetailSheet";
import { useState } from "react";

interface MembersTableProps {
    members: Member[];
}

export function MembersTable({ members }: MembersTableProps) {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const { replace } = useRouter();
    
    const [selectedMember, setSelectedMember] = useState<Member | null>(null);
    const [isSheetOpen, setIsSheetOpen] = useState(false);

    const handleRowClick = (member: Member) => {
        setSelectedMember(member);
        setIsSheetOpen(true);
    };

    function handleSearch(term: string) {
        const params = new URLSearchParams(searchParams);
        if (term) {
            params.set("query", term);
        } else {
            params.delete("query");
        }
        replace(`${pathname}?${params.toString()}`);
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search members..."
                        className="pl-9"
                        defaultValue={searchParams.get("query")?.toString()}
                        onChange={(e) => handleSearch(e.target.value)}
                    />
                </div>
            </div>

            {/* Desktop View */}
            <div className="hidden md:block rounded-md border bg-card overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Name</TableHead>
                            <TableHead>House</TableHead>
                            <TableHead>Phone</TableHead>
                            <TableHead>Monthly Amount</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {members.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="text-center h-24 text-muted-foreground">
                                    No members found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            members.map((member) => (
                                <TableRow 
                                    key={member.id}
                                    className="cursor-pointer hover:bg-muted/50 transition-colors"
                                    onClick={() => handleRowClick(member)}
                                >
                                    <TableCell className="font-medium">{member.name}</TableCell>
                                    <TableCell>{member.houseName || "-"}</TableCell>
                                    <TableCell>{member.phone || "-"}</TableCell>
                                    <TableCell>₹{member.monthlyAmount}</TableCell>
                                    <TableCell>
                                        <Badge variant={member.status === "ACTIVE" ? "default" : "secondary"}>
                                            {member.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                        <div className="flex justify-end gap-2">
                                            <EditMemberDialog member={member} />
                                            <DeleteMemberDialog member={member} />
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Mobile View */}
            <div className="grid grid-cols-1 gap-4 md:hidden">
                {members.length === 0 ? (
                    <div className="text-center p-4 text-muted-foreground border rounded-md bg-card">
                        No members found.
                    </div>
                ) : (
                    members.map((member) => (
                        <div 
                            key={member.id} 
                            className="flex flex-col p-4 border rounded-md bg-card gap-3 cursor-pointer hover:bg-muted/50 transition-colors"
                            onClick={() => handleRowClick(member)}
                        >
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="font-medium text-lg">{member.name}</h3>
                                    <p className="text-sm text-muted-foreground">{member.houseName || "No house info"}</p>
                                </div>
                                <Badge variant={member.status === "ACTIVE" ? "default" : "secondary"}>
                                    {member.status}
                                </Badge>
                            </div>
                            <div className="flex justify-between items-center text-sm">
                                <span className="text-muted-foreground">{member.phone || "No phone"}</span>
                                <span className="font-semibold text-primary">₹{member.monthlyAmount}/mo</span>
                            </div>
                            <div className="flex justify-end gap-2 pt-2 border-t mt-1" onClick={(e) => e.stopPropagation()}>
                                <EditMemberDialog member={member} />
                                <DeleteMemberDialog member={member} />
                            </div>
                        </div>
                    ))
                )}
            </div>

            <MemberDetailSheet 
                open={isSheetOpen}
                onOpenChange={setIsSheetOpen}
                member={selectedMember}
            />
        </div>
    );
}
