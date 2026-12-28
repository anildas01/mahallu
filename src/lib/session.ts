import { createHash } from "node:crypto";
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

function getDefaultSessionDependencies(): SessionDependencies {
  return {
    async getRawSession(): Promise<RawAuthSession | null> {
      const reqHeaders = await headers();
      const result = await auth.api.getSession({ headers: reqHeaders });
      if (!result || !result.session || !result.user) {
        return null;
      }
      return result as RawAuthSession;
    },
    async findUserById(userId: string): Promise<LiveUserRecord | null> {
      const rows = await db
        .select({
          id: users.id,
          username: users.username,
          email: users.email,
          name: users.name,
          role: users.role,
          collectorCode: users.collectorCode,
          isActive: users.isActive,
          banned: users.banned,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      return rows[0] ?? null;
    },
    async findSessionById(sessionId: string): Promise<LiveSessionRecord | null> {
      const rows = await db
        .select({
          id: sessions.id,
          userId: sessions.userId,
          expiresAt: sessions.expiresAt,
        })
        .from(sessions)
        .where(eq(sessions.id, sessionId))
        .limit(1);

      return rows[0] ?? null;
    },
    getClientIp: readClientIpFromHeaders,
  };
}

function resolveSessionDependencies(): SessionDependencies {
  return testSessionDepsOverride ?? getDefaultSessionDependencies();
}

export async function getRequestClientIp(): Promise<string | null> {
  const deps = resolveSessionDependencies();
  if (deps.getClientIp) {
    return deps.getClientIp();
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
  const deps = resolveSessionDependencies();

  const rawSession = await deps.getRawSession();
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

  const [liveUser, liveSession] = await Promise.all([
    deps.findUserById(rawSession.user.id),
    deps.findSessionById(rawSession.session.id),
  ]);

  if (
    !liveSession ||
    liveSession.userId !== rawSession.user.id ||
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
