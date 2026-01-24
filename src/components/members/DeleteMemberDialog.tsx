"use client";

import { useState } from "react";
import { deleteMember } from "@/actions/member.actions";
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
import { Trash2 } from "lucide-react";
import { Member } from "@prisma/client";

interface DeleteMemberDialogProps {
    member: Member;
}

export function DeleteMemberDialog({ member }: DeleteMemberDialogProps) {
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleDelete = async () => {
        const result = await deleteMember(member.id);
        if (result.success) {
            setOpen(false);
            setError(null);
        } else {
            setError(result.error || "Failed to delete member");
        }
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                >
                    <Trash2 className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>Delete Member</DialogTitle>
                    <DialogDescription>
                        Are you sure you want to delete <span className="font-semibold">{member.name}</span>? This action cannot be undone.
                        {error && (
                            <span className="block mt-2 text-destructive font-medium">
                                {error}
                            </span>
                        )}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter className="flex-wrap">
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                            setOpen(false);
                            setError(null);
                        }}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="destructive"
                        onClick={handleDelete}
                    >
                        Delete
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog >
    );
}
