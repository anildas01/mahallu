"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, Archive, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { archiveMemberAction } from "@/actions/member.actions";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ARCHIVE_MEMBER_STATUSES,
  MEMBER_STATUS_LABELS,
  type ArchiveMemberStatus,
} from "@/lib/member-validation";

interface ArchiveMemberDialogProps {
  memberId: number;
  memberNameEn: string;
  disabled?: boolean;
  triggerVariant?: "outline" | "ghost" | "secondary";
  triggerSize?: "default" | "sm";
  onArchived: () => void;
}

export function ArchiveMemberDialog({
  memberId,
  memberNameEn,
  disabled = false,
  triggerVariant = "outline",
  triggerSize = "default",
  onArchived,
}: ArchiveMemberDialogProps) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<ArchiveMemberStatus>("INACTIVE");
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function resetForm() {
    setStatus("INACTIVE");
    setReason("");
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const result = await archiveMemberAction({
        memberId,
        status,
        reason,
      });

      if (!result.ok) {
        setFormError(result.error.message);
        setFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        return;
      }

      toast.success(
        `Soft-archived ${memberNameEn} as ${MEMBER_STATUS_LABELS[result.data.status].en}. All receipts remain preserved.`,
      );
      resetForm();
      setOpen(false);
      onArchived();
    } catch {
      const fallback = "Unable to archive member.";
      setFormError(fallback);
      toast.error(fallback);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          resetForm();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant={triggerVariant}
          size={triggerSize}
          disabled={disabled}
        >
          <Archive className="size-4" aria-hidden="true" />
          <span>Archive</span>
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Soft-Archive Member</DialogTitle>
          <DialogDescription>
            Update status for{" "}
            <span className="font-semibold text-foreground">
              {memberNameEn}
            </span>
            . Financial ledgers are append-only — zero receipts or allocations
            will be deleted.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="flex items-start gap-2.5 rounded-lg border border-primary/30 bg-secondary/50 px-3 py-2.5 text-xs text-secondary-foreground">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Zero-Deletion Audit Guarantee</p>
              <p className="text-muted-foreground">
                100% of past receipts, fee schedules, and audit logs remain
                permanently intact for committee accounting and audits.
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              aria-live="assertive"
              className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="arch-status">Archive Status *</Label>
            <Select
              value={status}
              onValueChange={(v) => setStatus(v as ArchiveMemberStatus)}
              disabled={submitting}
            >
              <SelectTrigger id="arch-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ARCHIVE_MEMBER_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {MEMBER_STATUS_LABELS[st].en} ({MEMBER_STATUS_LABELS[st].ml})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.status && (
              <p className="text-xs text-destructive">
                {fieldErrors.status[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="arch-reason">Reason for Archiving *</Label>
            <Input
              id="arch-reason"
              required
              minLength={5}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Family relocated to another Mahallu"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.reason)}
            />
            <p className="text-xs text-muted-foreground">
              Minimum 5 characters. Recorded permanently in the audit log.
            </p>
            {fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {fieldErrors.reason[0]}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} aria-busy={submitting}>
              {submitting ? (
                <>
                  <Loader2
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  Archiving…
                </>
              ) : (
                "Confirm Soft-Archive"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
