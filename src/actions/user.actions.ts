"use server";

import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, asc, eq, ne, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { accounts, sessions, users } from "@/db/schema";
import { ALL_ROLES, isValidRole, type Role } from "@/lib/rbac";
import {
  err,
  formatZodFieldErrors,
  ok,
  type ActionResult,
} from "@/lib/result";
import {
  getRequestClientIp,
  hashIp,
  insertAuditLog,
  requireSession,
} from "@/lib/session";
import {
  createUserSchema,
  toggleUserActiveSchema,
  updateOwnPasswordSchema,
  updateUserRoleSchema,
  type SanitizedUser,
} from "@/lib/user-validation";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Revalidation is a no-op outside Next.js request lifecycle (e.g., Vitest).
  }
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toSanitizedUser(row: {
  id: string;
  name: string;
  email: string;
  username: string | null;
  displayUsername: string | null;
  role: string;
  collectorCode: string | null;
  isActive: boolean;
  banned: boolean;
  twoFactorEnabled: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}): SanitizedUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    username: row.username ?? null,
    displayUsername: row.displayUsername ?? null,
    role: isValidRole(row.role) ? row.role : "COLLECTOR",
    collectorCode: row.collectorCode ?? null,
    isActive: row.isActive,
    banned: row.banned,
    twoFactorEnabled: row.twoFactorEnabled,
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  };
}

function getPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause;
  if (cause && typeof cause.code === "string") {
    return cause.code;
  }
  return null;
}

export async function listUsersAction(): Promise<ActionResult<SanitizedUser[]>> {
  const authResult = await requireSession(["PRESIDENT_ADMIN"]);
  if (!authResult.ok) {
    return authResult;
  }

  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        username: users.username,
        displayUsername: users.displayUsername,
        role: users.role,
        collectorCode: users.collectorCode,
        isActive: users.isActive,
        banned: users.banned,
        twoFactorEnabled: users.twoFactorEnabled,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt), asc(users.name));

    return ok(rows.map(toSanitizedUser), authResult.requestId);
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to load committee user accounts.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function createUserAction(
  input: unknown,
): Promise<ActionResult<SanitizedUser>> {
  const authResult = await requireSession(["PRESIDENT_ADMIN"]);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted user fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const passwordHash = await hashPassword(data.password);
  const now = new Date();
  const userId = globalThis.crypto.randomUUID();
  const accountId = globalThis.crypto.randomUUID();

  try {
    const result = await db.transaction(async (tx) => {
      const conflictConditions = [
        eq(users.email, data.email),
        eq(users.username, data.username),
      ];
      if (data.collectorCode) {
        conflictConditions.push(eq(users.collectorCode, data.collectorCode));
      }

      const existing = await tx
        .select({
          id: users.id,
          email: users.email,
          username: users.username,
          collectorCode: users.collectorCode,
        })
        .from(users)
        .where(or(...conflictConditions))
        .limit(1);

      if (existing[0]) {
        if (existing[0].username === data.username) {
          return err(
            "CONFLICT",
            "That username is already in use.",
            { username: ["Username is already assigned to another account."] },
            authResult.requestId,
          );
        }
        if (existing[0].email === data.email) {
          return err(
            "CONFLICT",
            "That email address is already in use.",
            { email: ["Email address is already assigned to another account."] },
            authResult.requestId,
          );
        }
        return err(
          "CONFLICT",
          "That collector code is already in use.",
          {
            collectorCode: [
              "Collector code is already assigned to another account.",
            ],
          },
          authResult.requestId,
        );
      }

      await tx.insert(users).values({
        id: userId,
        name: data.name,
        email: data.email,
        emailVerified: true,
        username: data.username,
        displayUsername: data.username,
        role: data.role,
        banned: false,
        twoFactorEnabled: false,
        collectorCode: data.collectorCode,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(accounts).values({
        id: accountId,
        accountId: userId,
        providerId: "credential",
        userId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      });

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "USER_CREATED",
        entityType: "user",
        entityId: userId,
        beforeState: null,
        afterState: {
          id: userId,
          username: data.username,
          email: data.email,
          name: data.name,
          role: data.role,
          collectorCode: data.collectorCode,
          isActive: true,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        toSanitizedUser({
          id: userId,
          name: data.name,
          email: data.email,
          username: data.username,
          displayUsername: data.username,
          role: data.role,
          collectorCode: data.collectorCode,
          isActive: true,
          banned: false,
          twoFactorEnabled: false,
          createdAt: now,
          updatedAt: now,
        }),
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/users");
    }

    return result;
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return err(
        "CONFLICT",
        "A user with that username, email, or collector code already exists.",
        undefined,
        authResult.requestId,
      );
    }

    return err(
      "INTERNAL_ERROR",
      "Unable to create committee user account.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function updateUserRoleAction(
  input: unknown,
): Promise<
  ActionResult<{
    userId: string;
    role: Role;
    revokedSessionsCount: number;
  }>
> {
  const authResult = await requireSession(["PRESIDENT_ADMIN"]);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = updateUserRoleSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid role update request.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: users.id,
          role: users.role,
          isActive: users.isActive,
          banned: users.banned,
        })
        .from(users)
        .where(eq(users.id, data.userId))
        .limit(1);

      const target = targetRows[0];
      if (!target) {
        return err(
          "NOT_FOUND",
          "User account not found.",
          undefined,
          authResult.requestId,
        );
      }

      if (target.role === data.role) {
        return ok(
          {
            userId: target.id,
            role: data.role,
            revokedSessionsCount: 0,
          },
          authResult.requestId,
        );
      }

      if (
        target.role === "PRESIDENT_ADMIN" &&
        data.role !== "PRESIDENT_ADMIN" &&
        target.isActive &&
        !target.banned
      ) {
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.role, "PRESIDENT_ADMIN"),
              eq(users.isActive, true),
              eq(users.banned, false),
            ),
          );

        if (activeAdmins.length <= 1) {
          return err(
            "CONFLICT",
            "Cannot demote the last active President / Admin account.",
            undefined,
            authResult.requestId,
          );
        }
      }

      await tx
        .update(users)
        .set({
          role: data.role,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));

      const revoked = await tx
        .delete(sessions)
        .where(eq(sessions.userId, target.id))
        .returning({ id: sessions.id });

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "USER_ROLE_CHANGED",
        entityType: "user",
        entityId: target.id,
        beforeState: { role: target.role },
        afterState: {
          role: data.role,
          sessionsRevoked: revoked.length,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          userId: target.id,
          role: data.role,
          revokedSessionsCount: revoked.length,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/users");
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to update user role.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function toggleUserActiveAction(
  input: unknown,
): Promise<
  ActionResult<{
    userId: string;
    isActive: boolean;
    revokedSessionsCount: number;
  }>
> {
  const authResult = await requireSession(["PRESIDENT_ADMIN"]);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = toggleUserActiveSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Invalid account status update request.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  if (!data.isActive && data.userId === authResult.actor.userId) {
    return err(
      "CONFLICT",
      "You cannot deactivate your own active account.",
      undefined,
      authResult.requestId,
    );
  }

  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: users.id,
          role: users.role,
          isActive: users.isActive,
          banned: users.banned,
        })
        .from(users)
        .where(eq(users.id, data.userId))
        .limit(1);

      const target = targetRows[0];
      if (!target) {
        return err(
          "NOT_FOUND",
          "User account not found.",
          undefined,
          authResult.requestId,
        );
      }

      if (
        !data.isActive &&
        target.role === "PRESIDENT_ADMIN" &&
        target.isActive &&
        !target.banned
      ) {
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.role, "PRESIDENT_ADMIN"),
              eq(users.isActive, true),
              eq(users.banned, false),
            ),
          );

        if (activeAdmins.length <= 1) {
          return err(
            "CONFLICT",
            "Cannot deactivate the last active President / Admin account.",
            undefined,
            authResult.requestId,
          );
        }
      }

      await tx
        .update(users)
        .set({
          isActive: data.isActive,
          banned: !data.isActive,
          banReason: data.isActive
            ? null
            : (data.reason || "Account disabled by President / Admin"),
          banExpires: null,
          updatedAt: now,
        })
        .where(eq(users.id, target.id));

      const revoked = await tx
        .delete(sessions)
        .where(eq(sessions.userId, target.id))
        .returning({ id: sessions.id });

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: data.isActive ? "USER_ENABLED" : "USER_DISABLED",
        entityType: "user",
        entityId: target.id,
        beforeState: {
          isActive: target.isActive,
          banned: target.banned,
        },
        afterState: {
          isActive: data.isActive,
          banned: !data.isActive,
          sessionsRevoked: revoked.length,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          userId: target.id,
          isActive: data.isActive,
          revokedSessionsCount: revoked.length,
        },
        authResult.requestId,
      );
    });

    if (result.ok) {
      safeRevalidatePath("/users");
    }

    return result;
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to update user account status.",
      undefined,
      authResult.requestId,
    );
  }
}

export async function updateOwnPasswordAction(
  input: unknown,
): Promise<ActionResult<{ revokedOtherSessionsCount: number }>> {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    return authResult;
  }

  const parsed = updateOwnPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      "VALIDATION_ERROR",
      "Please fix the highlighted password fields.",
      formatZodFieldErrors(parsed.error),
      authResult.requestId,
    );
  }

  const data = parsed.data;
  const ipHash = hashIp(await getRequestClientIp());
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const accountRows = await tx
        .select({
          id: accounts.id,
          password: accounts.password,
        })
        .from(accounts)
        .where(
          and(
            eq(accounts.userId, authResult.actor.userId),
            eq(accounts.providerId, "credential"),
          ),
        )
        .limit(1);

      const credentialAccount = accountRows[0];
      if (!credentialAccount || !credentialAccount.password) {
        return err(
          "NOT_FOUND",
          "Password credential account not found.",
          undefined,
          authResult.requestId,
        );
      }

      const currentMatches = await verifyPassword({
        hash: credentialAccount.password,
        password: data.currentPassword,
      });

      if (!currentMatches) {
        return err(
          "VALIDATION_ERROR",
          "Current password is incorrect.",
          { currentPassword: ["Current password is incorrect."] },
          authResult.requestId,
        );
      }

      const newPasswordHash = await hashPassword(data.newPassword);

      await tx
        .update(accounts)
        .set({
          password: newPasswordHash,
          updatedAt: now,
        })
        .where(eq(accounts.id, credentialAccount.id));

      const revokedOtherSessions = await tx
        .delete(sessions)
        .where(
          and(
            eq(sessions.userId, authResult.actor.userId),
            ne(sessions.id, authResult.actor.sessionId),
          ),
        )
        .returning({ id: sessions.id });

      await insertAuditLog(tx, {
        actorUserId: authResult.actor.userId,
        actorRole: authResult.actor.role,
        action: "USER_PASSWORD_CHANGED",
        entityType: "user",
        entityId: authResult.actor.userId,
        beforeState: null,
        afterState: {
          otherSessionsRevoked: revokedOtherSessions.length,
        },
        requestId: authResult.requestId,
        ipHash,
      });

      return ok(
        {
          revokedOtherSessionsCount: revokedOtherSessions.length,
        },
        authResult.requestId,
      );
    });
  } catch {
    return err(
      "INTERNAL_ERROR",
      "Unable to update password.",
      undefined,
      authResult.requestId,
    );
  }
}
