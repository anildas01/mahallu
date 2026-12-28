import { createHash } from "node:crypto";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db";
import { auditLogs, sessions, users } from "@/db/schema";
import { auth } from "@/lib/auth";
import { isRoleAllowed, isValidRole, type Role } from "@/lib/rbac";
import type { ActionError } from "@/lib/result";

export interface AuthenticatedActor {
  userId: string;
  username: string | null;
  email: string;
  name: string;
  role: Role;
  collectorCode: string | null;
  sessionId: string;
}

export type RequireSessionResult =
  | { ok: true; actor: AuthenticatedActor; requestId: string }
  | { ok: false; error: ActionError };

export interface RawAuthSession {
  session: {
    id: string;
    userId: string;
    expiresAt?: Date | string;
  };
  user: {
    id: string;
    email?: string;
    name?: string;
    username?: string | null;
    role?: string | null;
    collectorCode?: string | null;
    isActive?: boolean;
    banned?: boolean | null;
  };
}

export interface LiveUserRecord {
  id: string;
  username: string | null;
  email: string;
  name: string;
  role: string;
  collectorCode: string | null;
  isActive: boolean;
  banned: boolean;
}

export interface LiveSessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface SessionDependencies {
  getRawSession: () => Promise<RawAuthSession | null>;
  findUserById: (userId: string) => Promise<LiveUserRecord | null>;
  findSessionById: (sessionId: string) => Promise<LiveSessionRecord | null>;
  getClientIp?: () => Promise<string | null>;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let testSessionDepsOverride: SessionDependencies | null = null;

/**
 * Registers injectable session/DB lookup dependencies for automated unit tests.
 * Permanently blocked outside `NODE_ENV=test` / Vitest runtimes.
 */
export function setSessionDependenciesForTesting(
  deps: SessionDependencies | null,
): void {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error(
      "Session dependency overrides are only permitted in test environments.",
    );
  }
  testSessionDepsOverride = deps;
}

async function readClientIpFromHeaders(): Promise<string | null> {
  try {
    const reqHeaders = await headers();
    const forwardedFor = reqHeaders.get("x-forwarded-for");
    if (forwardedFor) {
      const firstIp = forwardedFor.split(",")[0]?.trim();
      if (firstIp) {
        return firstIp;
      }
    }
    const realIp = reqHeaders.get("x-real-ip")?.trim();
    return realIp && realIp.length > 0 ? realIp : null;
  } catch {
    return null;
  }
}

/**
 * Request-scoped React `cache()` verification of the active session + user row
 * via ONE single JOIN query against PostgreSQL.
 *
 * Strictly scoped to a single HTTP request (never shared across requests), so
 * revoked sessions and disabled users are rejected immediately on the next request
 * while Layout + Page + Server Actions avoid repeating redundant DB round-trips.
 */
const resolveLiveSessionForCurrentRequest = cache(
  async (): Promise<{
    user: LiveUserRecord;
    session: LiveSessionRecord;
  } | null> => {
    const reqHeaders = await headers();
    const cookieHeader = reqHeaders.get("cookie") ?? "";
    if (!cookieHeader.includes("better-auth.session_token")) {
      return null;
    }

    const result = await auth.api.getSession({ headers: reqHeaders });
    if (!result?.session?.id || !result?.user?.id) {
      return null;
    }

    const rows = await db
      .select({
        sessionId: sessions.id,
        sessionUserId: sessions.userId,
        sessionExpiresAt: sessions.expiresAt,
        userId: users.id,
        username: users.username,
        email: users.email,
        name: users.name,
        role: users.role,
        collectorCode: users.collectorCode,
        isActive: users.isActive,
        banned: users.banned,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.id, result.session.id))
      .limit(1);

    const row = rows[0];
    if (!row || row.sessionUserId !== result.user.id) {
      return null;
    }

    return {
      session: {
        id: row.sessionId,
        userId: row.sessionUserId,
        expiresAt: row.sessionExpiresAt,
      },
      user: {
        id: row.userId,
        username: row.username,
        email: row.email,
        name: row.name,
        role: row.role,
        collectorCode: row.collectorCode,
        isActive: row.isActive,
        banned: row.banned,
      },
    };
  },
);

export async function getRequestClientIp(): Promise<string | null> {
  if (testSessionDepsOverride?.getClientIp) {
    return testSessionDepsOverride.getClientIp();
  }
  return readClientIpFromHeaders();
}

/**
 * Layer 2 authoritative authentication & RBAC guard.
 * Must be invoked on Line 1 of every Server Component page, Route Handler, and Server Action.
 *
 * Always verifies live `users` (`isActive && !banned`) AND live `sessions` rows in PostgreSQL
 * so revoked or disabled sessions are rejected immediately even inside the 5-minute cookie cache.
 */
export async function requireSession(
  allowedRoles?: readonly Role[],
  requestId?: string,
): Promise<RequireSessionResult> {
  const reqId = requestId ?? globalThis.crypto.randomUUID();

  let liveUser: LiveUserRecord | null = null;
  let liveSession: LiveSessionRecord | null = null;
  let rawUserId: string | null = null;

  if (testSessionDepsOverride) {
    const rawSession = await testSessionDepsOverride.getRawSession();
    if (!rawSession?.session?.id || !rawSession?.user?.id) {
      return {
        ok: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required.",
          requestId: reqId,
        },
      };
    }
    rawUserId = rawSession.user.id;
    [liveUser, liveSession] = await Promise.all([
      testSessionDepsOverride.findUserById(rawSession.user.id),
      testSessionDepsOverride.findSessionById(rawSession.session.id),
    ]);
  } else {
    const resolved = await resolveLiveSessionForCurrentRequest();
    if (!resolved) {
      return {
        ok: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required.",
          requestId: reqId,
        },
      };
    }
    liveUser = resolved.user;
    liveSession = resolved.session;
    rawUserId = resolved.user.id;
  }

  if (
    !liveSession ||
    liveSession.userId !== rawUserId ||
    new Date(liveSession.expiresAt).getTime() <= Date.now()
  ) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication required.",
        requestId: reqId,
      },
    };
  }

  if (!liveUser || liveUser.isActive !== true || liveUser.banned !== false) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication required.",
        requestId: reqId,
      },
    };
  }

  if (
    !isValidRole(liveUser.role) ||
    (allowedRoles &&
      allowedRoles.length > 0 &&
      !isRoleAllowed(liveUser.role, allowedRoles))
  ) {
    return {
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Insufficient role permissions.",
        requestId: reqId,
      },
    };
  }

  return {
    ok: true,
    actor: {
      userId: liveUser.id,
      username: liveUser.username ?? null,
      email: liveUser.email,
      name: liveUser.name,
      role: liveUser.role,
      collectorCode: liveUser.collectorCode ?? null,
      sessionId: liveSession.id,
    },
    requestId: reqId,
  };
}

/**
 * Computes a salted SHA-256 hex digest of an IP address for DPDP data minimization.
 * Raw IP addresses are never persisted in `audit_logs`.
 */
export function hashIp(ip: string | null): string | null {
  if (!ip) {
    return null;
  }

  const firstIp = ip.split(",")[0]?.trim().toLowerCase();
  if (!firstIp) {
    return null;
  }

  const salt =
    process.env.AUDIT_IP_SALT ||
    process.env.BETTER_AUTH_SECRET ||
    "mahallu-fund-dpdp-ip-salt";

  return createHash("sha256").update(`${salt}:${firstIp}`).digest("hex");
}

export interface AuditLogEntry {
  actorUserId: string | null;
  actorRole: Role | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  requestId: string;
  ipHash?: string | null;
}

export interface AuditInsertExecutor {
  insert: typeof db.insert;
}

/**
 * Writes an append-only audit log entry inside the caller's DB transaction.
 */
export async function insertAuditLog(
  tx: AuditInsertExecutor,
  entry: AuditLogEntry,
): Promise<void> {
  const normalizedRequestId = UUID_PATTERN.test(entry.requestId)
    ? entry.requestId
    : globalThis.crypto.randomUUID();

  await tx.insert(auditLogs).values({
    actorUserId: entry.actorUserId,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    beforeState: entry.beforeState ?? null,
    afterState: entry.afterState ?? null,
    requestId: normalizedRequestId,
    ipHash: entry.ipHash ?? null,
  });
}
