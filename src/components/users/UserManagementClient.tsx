"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  KeyRound,
  Loader2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  createUserAction,
  toggleUserActiveAction,
  updateUserRoleAction,
} from "@/actions/user.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChangePasswordForm } from "@/components/users/ChangePasswordForm";
import { ALL_ROLES, ROLE_LABELS, type Role } from "@/lib/rbac";
import type { AuthenticatedActor } from "@/lib/session";
import type { SanitizedUser } from "@/lib/user-validation";

interface UserManagementClientProps {
  initialUsers: SanitizedUser[];
  currentActor: AuthenticatedActor;
}

type ActiveTab = "accounts" | "password";

export function UserManagementClient({
  initialUsers,
  currentActor,
}: UserManagementClientProps) {
  const router = useRouter();
  const [usersList, setUsersList] = useState<SanitizedUser[]>(initialUsers);
  const [activeTab, setActiveTab] = useState<ActiveTab>("accounts");
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  // Create User Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] = useState<
    Record<string, string[]>
  >({});

  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("COLLECTOR");
  const [collectorCode, setCollectorCode] = useState("");
  const [password, setPassword] = useState("");

  function resetCreateForm() {
    setUsername("");
    setName("");
    setEmail("");
    setRole("COLLECTOR");
    setCollectorCode("");
    setPassword("");
    setCreateError(null);
    setCreateFieldErrors({});
  }

  async function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreateFieldErrors({});
    setCreating(true);

    try {
      const result = await createUserAction({
        username,
        name,
        email,
        role,
        collectorCode: collectorCode || undefined,
        password,
      });

      if (!result.ok) {
        setCreateError(result.error.message);
        setCreateFieldErrors(result.error.fieldErrors ?? {});
        toast.error(result.error.message);
        setCreating(false);
        return;
      }

      setUsersList((prev) => [...prev, result.data]);
      toast.success(
        `Created ${result.data.name} (${ROLE_LABELS[result.data.role].en}).`,
      );
      resetCreateForm();
      setDialogOpen(false);
      router.refresh();
    } catch {
      const fallback = "Unable to create user account. Please try again.";
      setCreateError(fallback);
      toast.error(fallback);
    } finally {
      setCreating(false);
    }
  }

  async function handleRoleChange(targetUser: SanitizedUser, nextRole: Role) {
    if (targetUser.role === nextRole) {
      return;
    }

    setPendingUserId(targetUser.id);
    try {
      const result = await updateUserRoleAction({
        userId: targetUser.id,
        role: nextRole,
      });

      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }

      setUsersList((prev) =>
        prev.map((u) =>
          u.id === targetUser.id ? { ...u, role: result.data.role } : u,
        ),
      );
      toast.success(
        `Updated ${targetUser.name} to ${ROLE_LABELS[result.data.role].en}. Active sessions revoked.`,
      );
      router.refresh();
    } catch {
      toast.error("Unable to update user role.");
    } finally {
      setPendingUserId(null);
    }
  }

  async function handleToggleActive(
    targetUser: SanitizedUser,
    nextActive: boolean,
  ) {
    setPendingUserId(targetUser.id);
    try {
      const result = await toggleUserActiveAction({
        userId: targetUser.id,
        isActive: nextActive,
      });

      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }

      setUsersList((prev) =>
        prev.map((u) =>
          u.id === targetUser.id
            ? {
                ...u,
                isActive: result.data.isActive,
                banned: !result.data.isActive,
              }
            : u,
        ),
      );

      toast.success(
        result.data.isActive
          ? `${targetUser.name} account enabled.`
          : `${targetUser.name} disabled and all active sessions revoked.`,
      );
      router.refresh();
    } catch {
      toast.error("Unable to update account status.");
    } finally {
      setPendingUserId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Committee Users &amp; Roles
          </h1>
          <p className="lang-ml text-base font-medium text-primary">
            കമ്മിറ്റി ഉപയോക്താക്കളും ചുമതലകളും
          </p>
          <p className="text-sm text-muted-foreground">
            Manage 5-role Mahallu access. Role changes and account disabling
            revoke active sessions immediately.
          </p>
        </div>

        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => {
            setDialogOpen(open);
            if (!open) {
              resetCreateForm();
            }
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <UserPlus className="size-4" aria-hidden="true" />
              Add Committee User
            </Button>
          </DialogTrigger>

          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create Committee Account</DialogTitle>
              <DialogDescription>
                Assign an office-bearer role and strong initial password (12+
                characters). Every creation is recorded in the audit log.
              </DialogDescription>
            </DialogHeader>

            <form
              onSubmit={handleCreateUser}
              className="space-y-4"
              noValidate
            >
              {createError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
                >
                  <AlertCircle
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{createError}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cu-name">Full Name</Label>
                  <Input
                    id="cu-name"
                    name="name"
                    required
                    disabled={creating}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Abdul Rahman K."
                    aria-invalid={Boolean(createFieldErrors.name)}
                  />
                  {createFieldErrors.name && (
                    <p className="text-xs text-destructive">
                      {createFieldErrors.name[0]}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cu-username">Username</Label>
                  <Input
                    id="cu-username"
                    name="username"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    disabled={creating}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="collector.ward1"
                    aria-invalid={Boolean(createFieldErrors.username)}
                  />
                  {createFieldErrors.username && (
                    <p className="text-xs text-destructive">
                      {createFieldErrors.username[0]}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cu-email">Email Address</Label>
                <Input
                  id="cu-email"
                  name="email"
                  type="email"
                  required
                  disabled={creating}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officebearer@mahallu.org"
                  aria-invalid={Boolean(createFieldErrors.email)}
                />
                {createFieldErrors.email && (
                  <p className="text-xs text-destructive">
                    {createFieldErrors.email[0]}
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cu-role">Committee Role</Label>
                  <Select
                    value={role}
                    onValueChange={(value) => setRole(value as Role)}
                    disabled={creating}
                  >
                    <SelectTrigger id="cu-role" aria-label="Committee role">
                      <SelectValue placeholder="Select role" />
                    </SelectTrigger>
                    <SelectContent>
                      {ALL_ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLE_LABELS[r].en}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {createFieldErrors.role && (
                    <p className="text-xs text-destructive">
                      {createFieldErrors.role[0]}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cu-collector">
                    Collector Code{" "}
                    <span className="font-normal text-muted-foreground">
                      (optional)
                    </span>
                  </Label>
                  <Input
                    id="cu-collector"
                    name="collectorCode"
                    disabled={creating}
                    value={collectorCode}
                    onChange={(e) => setCollectorCode(e.target.value)}
                    placeholder="COL-01"
                    aria-invalid={Boolean(createFieldErrors.collectorCode)}
                  />
                  {createFieldErrors.collectorCode && (
                    <p className="text-xs text-destructive">
                      {createFieldErrors.collectorCode[0]}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cu-password">Initial Password</Label>
                <Input
                  id="cu-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  disabled={creating}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(createFieldErrors.password)}
                  aria-describedby="cu-password-hint"
                />
                <p
                  id="cu-password-hint"
                  className="text-xs text-muted-foreground"
                >
                  Minimum 12 characters with uppercase, lowercase, digit, and
                  special character.
                </p>
                {createFieldErrors.password && (
                  <p className="text-xs text-destructive">
                    {createFieldErrors.password[0]}
                  </p>
                )}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                  disabled={creating}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={creating} aria-busy={creating}>
                  {creating ? (
                    <>
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                      Creating…
                    </>
                  ) : (
                    "Create Account"
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div
        role="tablist"
        aria-label="User management views"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "accounts"}
          variant={activeTab === "accounts" ? "default" : "outline"}
          onClick={() => setActiveTab("accounts")}
        >
          <Users className="size-4" aria-hidden="true" />
          <span>Committee Accounts ({usersList.length})</span>
        </Button>

        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "password"}
          variant={activeTab === "password" ? "default" : "outline"}
          onClick={() => setActiveTab("password")}
        >
          <KeyRound className="size-4" aria-hidden="true" />
          <span>My Password &amp; Security</span>
        </Button>
      </div>

      {activeTab === "accounts" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Registered Accounts</CardTitle>
            <CardDescription>
              Each account has one active Mahallu role. Disabling an account or
              changing its role immediately revokes all active sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {usersList.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No committee user accounts found.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Officer</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Collector Code</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Active Access</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usersList.map((user) => {
                    const isSelf = user.id === currentActor.userId;
                    const isRowPending = pendingUserId === user.id;

                    return (
                      <TableRow key={user.id}>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">
                              {user.name}
                              {isSelf && (
                                <span className="ml-2 text-xs font-normal text-primary">
                                  (You)
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {user.username ? `@${user.username} · ` : ""}
                              {user.email}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="min-w-48">
                          <Select
                            value={user.role}
                            onValueChange={(value) =>
                              handleRoleChange(user, value as Role)
                            }
                            disabled={isRowPending}
                          >
                            <SelectTrigger
                              aria-label={`Change role for ${user.name}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ALL_ROLES.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {ROLE_LABELS[r].en}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>

                        <TableCell className="tabular-nums text-muted-foreground">
                          {user.collectorCode ?? "—"}
                        </TableCell>

                        <TableCell>
                          {user.isActive && !user.banned ? (
                            <Badge variant="success">Active</Badge>
                          ) : (
                            <Badge variant="destructive">Disabled</Badge>
                          )}
                        </TableCell>

                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <Switch
                              checked={user.isActive && !user.banned}
                              disabled={isSelf || isRowPending}
                              onCheckedChange={(checked) =>
                                handleToggleActive(user, checked)
                              }
                              aria-label={
                                isSelf
                                  ? `${user.name} cannot disable own account`
                                  : `Toggle active status for ${user.name}`
                              }
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : (
        <ChangePasswordForm actorName={currentActor.name} />
      )}
    </div>
  );
}
