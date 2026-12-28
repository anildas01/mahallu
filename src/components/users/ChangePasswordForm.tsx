"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { updateOwnPasswordAction } from "@/actions/user.actions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ChangePasswordFormProps {
  actorName: string;
}

export function ChangePasswordForm({ actorName }: ChangePasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [successNote, setSuccessNote] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSuccessNote(null);
    setIsPending(true);

    try {
      const result = await updateOwnPasswordAction({
        currentPassword,
        newPassword,
        confirmPassword,
      });

      if (!result.ok) {
        setFormError(result.error.message);
        setFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        setIsPending(false);
        return;
      }

      const revokedCount = result.data.revokedOtherSessionsCount;
      const summary =
        revokedCount > 0
          ? `Password updated. ${revokedCount} other active session${revokedCount === 1 ? "" : "s"} signed out.`
          : "Password updated securely.";

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessNote(summary);
      toast.success(summary);
    } catch {
      const fallback = "Unable to update password. Please try again.";
      setFormError(fallback);
      toast.error(fallback);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <KeyRound className="size-4 text-primary" aria-hidden="true" />
          Change My Password
        </CardTitle>
        <CardDescription>
          Update the login password for{" "}
          <span className="font-medium text-foreground">{actorName}</span>.
          Changing your password immediately signs out all other devices.
        </CardDescription>
        <p className="lang-ml text-xs font-medium text-primary">
          എന്റെ പാസ്‌വേഡ് മാറ്റുക (കുറഞ്ഞത് 12 അക്ഷരങ്ങൾ)
        </p>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formError && (
            <div
              role="alert"
              aria-live="assertive"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
          )}

          {successNote && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-lg border border-success/35 bg-success/10 px-3.5 py-3 text-sm text-success"
            >
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{successNote}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cp-current">Current Password</Label>
            <Input
              id="cp-current"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              disabled={isPending}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.currentPassword)}
              aria-describedby={
                fieldErrors.currentPassword ? "cp-current-err" : undefined
              }
            />
            {fieldErrors.currentPassword && (
              <p id="cp-current-err" className="text-xs text-destructive">
                {fieldErrors.currentPassword[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cp-new">New Password</Label>
            <Input
              id="cp-new"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              disabled={isPending}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.newPassword)}
              aria-describedby="cp-new-hint"
            />
            <p id="cp-new-hint" className="text-xs text-muted-foreground">
              Minimum 12 characters with uppercase, lowercase, number, and
              special character.
            </p>
            {fieldErrors.newPassword && (
              <p className="text-xs text-destructive">
                {fieldErrors.newPassword[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cp-confirm">Confirm New Password</Label>
            <Input
              id="cp-confirm"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              disabled={isPending}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              aria-describedby={
                fieldErrors.confirmPassword ? "cp-confirm-err" : undefined
              }
            />
            {fieldErrors.confirmPassword && (
              <p id="cp-confirm-err" className="text-xs text-destructive">
                {fieldErrors.confirmPassword[0]}
              </p>
            )}
          </div>

          <Button type="submit" disabled={isPending} aria-busy={isPending}>
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Updating Password…
              </>
            ) : (
              "Update Password"
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
