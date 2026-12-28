import { hashPassword, verifyPassword } from "better-auth/crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";
import { assertSecureRuntimeEnv, FatalSecurityError } from "@/lib/env";
import {
  ALL_ROLES,
  canRolePerform,
  isRoleAllowed,
  RBAC_PERMISSIONS,
  ROLE_LABELS,
  type Role,
} from "@/lib/rbac";
import {
  PROTECTED_ROUTE_PREFIXES,
  proxy,
  sanitizeRedirectPath,
} from "@/proxy";

// ============================================================================
// Hoisted In-Memory Transactional Drizzle Test Double
// Evaluates real Drizzle eq / ne / and / or predicates so server-side session
// revocation queries are verified faithfully without touching any live DB.
// ============================================================================

type TableName = "users" | "sessions" | "accounts" | "auditLogs";

interface MockColumn {
  __table: TableName;
  __prop: string;
  name: string;
}

interface MockTable {
  __name: TableName;
  [prop: string]: MockColumn | TableName;
}

interface InMemoryStore {
  users: Record<string, unknown>[];
  sessions: Record<string, unknown>[];
  accounts: Record<string, unknown>[];
  auditLogs: Record<string, unknown>[];
}

interface FakeSelectBuilder extends PromiseLike<Record<string, unknown>[]> {
  from(table: MockTable): FakeSelectBuilder;
  where(expr: unknown): FakeSelectBuilder;
  orderBy(...args: unknown[]): FakeSelectBuilder;
  limit(count: number): FakeSelectBuilder;
}

interface FakeMutationResult extends PromiseLike<void> {
  returning(
    fields?: Record<string, MockColumn>,
  ): Promise<Record<string, unknown>[]>;
}

interface FakeDbExecutor {
  select(fields?: Record<string, MockColumn>): FakeSelectBuilder;
  insert(table: MockTable): {
    values(
      payload: Record<string, unknown> | Record<string, unknown>[],
    ): FakeMutationResult;
  };
  update(table: MockTable): {
    set(patch: Record<string, unknown>): {
      where(expr: unknown): FakeMutationResult;
    };
  };
  delete(table: MockTable): {
    where(expr: unknown): FakeMutationResult;
  };
  transaction<T>(cb: (tx: FakeDbExecutor) => Promise<T>): Promise<T>;
}

const hoisted = vi.hoisted(() => {
  function createMockTable<T extends readonly string[]>(
    tableName: TableName,
    props: T,
  ): { __name: TableName } & Record<T[number], MockColumn> {
    const table: Record<string, unknown> = { __name: tableName };
    for (const prop of props) {
      table[prop] = {
        __table: tableName,
        __prop: prop,
        name: prop,
      } satisfies MockColumn;
    }
    return table as { __name: TableName } & Record<T[number], MockColumn>;
  }

  const rawMockTables = {
    users: createMockTable("users", [
      "id",
      "name",
      "email",
      "emailVerified",
      "image",
      "username",
      "displayUsername",
      "role",
      "banned",
      "banReason",
      "banExpires",
      "twoFactorEnabled",
      "collectorCode",
      "isActive",
      "createdAt",
      "updatedAt",
    ] as const),
    sessions: createMockTable("sessions", [
      "id",
      "expiresAt",
      "token",
      "createdAt",
      "updatedAt",
      "ipAddress",
      "userAgent",
      "userId",
      "impersonatedBy",
    ] as const),
    accounts: createMockTable("accounts", [
      "id",
      "accountId",
      "providerId",
      "userId",
      "password",
      "createdAt",
      "updatedAt",
    ] as const),
    auditLogs: createMockTable("auditLogs", [
      "id",
      "actorUserId",
      "actorRole",
      "action",
      "entityType",
      "entityId",
      "beforeState",
      "afterState",
      "requestId",
      "ipHash",
      "createdAt",
    ] as const),
  };

  let liveDbDelegate: Record<string, unknown> | null = null;
  let liveSchemaDelegate: Partial<Record<TableName, object>> | null = null;

  function createTableProxy<T extends object>(
    tableName: TableName,
    fallback: T,
  ): T {
    const resolveTarget = (): object =>
      liveSchemaDelegate?.[tableName] ?? fallback;

    return new Proxy(fallback, {
      get(_t, prop) {
        const target = resolveTarget();
        return Reflect.get(target, prop, target);
      },
      has(_t, prop) {
        return Reflect.has(resolveTarget(), prop);
      },
      ownKeys() {
        return Reflect.ownKeys(resolveTarget());
      },
      getOwnPropertyDescriptor(_t, prop) {
        const desc = Reflect.getOwnPropertyDescriptor(resolveTarget(), prop);
        if (desc) {
          return { ...desc, configurable: true };
        }
        return undefined;
      },
    });
  }

  const mockTables = {
    users: createTableProxy("users", rawMockTables.users),
    sessions: createTableProxy("sessions", rawMockTables.sessions),
    accounts: createTableProxy("accounts", rawMockTables.accounts),
    auditLogs: createTableProxy("auditLogs", rawMockTables.auditLogs),
  };

  const store: InMemoryStore = {
    users: [],
    sessions: [],
    accounts: [],
    auditLogs: [],
  };

  function resetStore(): void {
    store.users = [];
    store.sessions = [];
    store.accounts = [];
    store.auditLogs = [];
  }

  function evaluateDrizzlePredicate(
    expr: unknown,
    row: Record<string, unknown>,
  ): boolean {
    if (!expr || typeof expr !== "object") {
      return true;
    }

    const chunks = (expr as { queryChunks?: unknown[] }).queryChunks;
    if (!Array.isArray(chunks) || chunks.length === 0) {
      return true;
    }

    const hasAnd = chunks.some(
      (c) =>
        c &&
        typeof c === "object" &&
        Array.isArray((c as { value?: unknown[] }).value) &&
        (c as { value: unknown[] }).value[0] === " and ",
    );
    if (hasAnd) {
      const subExprs = chunks.filter(
        (c) =>
          c &&
          typeof c === "object" &&
          Array.isArray((c as { queryChunks?: unknown[] }).queryChunks),
      );
      return subExprs.every((sub) => evaluateDrizzlePredicate(sub, row));
    }

    const hasOr = chunks.some(
      (c) =>
        c &&
        typeof c === "object" &&
        Array.isArray((c as { value?: unknown[] }).value) &&
        (c as { value: unknown[] }).value[0] === " or ",
    );
    if (hasOr) {
      const subExprs = chunks.filter(
        (c) =>
          c &&
          typeof c === "object" &&
          Array.isArray((c as { queryChunks?: unknown[] }).queryChunks),
      );
      return subExprs.some((sub) => evaluateDrizzlePredicate(sub, row));
    }

    const nestedSqls = chunks.filter(
      (c) =>
        c &&
        typeof c === "object" &&
        Array.isArray((c as { queryChunks?: unknown[] }).queryChunks),
    );
    if (nestedSqls.length === 1) {
      return evaluateDrizzlePredicate(nestedSqls[0], row);
    }

    const opIdx = chunks.findIndex(
      (c) =>
        c &&
        typeof c === "object" &&
        Array.isArray((c as { value?: unknown[] }).value) &&
        typeof (c as { value: unknown[] }).value[0] === "string" &&
        ((c as { value: string[] }).value[0].includes("=") ||
          (c as { value: string[] }).value[0].includes("<>") ||
          (c as { value: string[] }).value[0].includes("!=")),
    );

    if (opIdx > 0 && opIdx + 1 < chunks.length) {
      const colChunk = chunks[opIdx - 1] as MockColumn | undefined;
      const opChunk = chunks[opIdx] as { value: string[] };
      const rawParam = chunks[opIdx + 1];
      const expectedValue =
        rawParam &&
        typeof rawParam === "object" &&
        "value" in (rawParam as Record<string, unknown>) &&
        !Array.isArray((rawParam as { value: unknown }).value)
          ? (rawParam as { value: unknown }).value
          : rawParam;

      if (colChunk && typeof colChunk === "object" && "__prop" in colChunk) {
        const op = opChunk.value[0].trim();
        const rowValue = row[colChunk.__prop];
        if (op === "=") {
          return rowValue === expectedValue;
        }
        if (op === "<>" || op === "!=") {
          return rowValue !== expectedValue;
        }
      }
    }

    return true;
  }

  function projectRow(
    row: Record<string, unknown>,
    fields?: Record<string, MockColumn>,
  ): Record<string, unknown> {
    if (!fields) {
      return { ...row };
    }
    const out: Record<string, unknown> = {};
    for (const [alias, col] of Object.entries(fields)) {
      out[alias] = row[col.__prop];
    }
    return out;
  }

  function createFakeDbExecutor(): FakeDbExecutor {
    const executor: FakeDbExecutor = {
      select(fields?: Record<string, MockColumn>): FakeSelectBuilder {
        let tableName: TableName = "users";
        let whereExpr: unknown = null;
        let limitCount: number | null = null;

        const execute = (): Record<string, unknown>[] => {
          const rows = store[tableName].filter((r) =>
            evaluateDrizzlePredicate(whereExpr, r),
          );
          const sliced =
            limitCount !== null ? rows.slice(0, limitCount) : rows;
          return sliced.map((r) => projectRow(r, fields));
        };

        const builder: FakeSelectBuilder = {
          from(table: MockTable) {
            tableName = table.__name;
            return builder;
          },
          where(expr: unknown) {
            whereExpr = expr;
            return builder;
          },
          orderBy() {
            return builder;
          },
          limit(count: number) {
            limitCount = count;
            return builder;
          },
          then<TResult1 = Record<string, unknown>[], TResult2 = never>(
            onfulfilled?:
              | ((
                  value: Record<string, unknown>[],
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?:
              | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
              | null,
          ) {
            return Promise.resolve(execute()).then(onfulfilled, onrejected);
          },
        };

        return builder;
      },

      insert(table: MockTable) {
        return {
          values(
            payload: Record<string, unknown> | Record<string, unknown>[],
          ): FakeMutationResult {
            const rowsToInsert = Array.isArray(payload) ? payload : [payload];
            const inserted = rowsToInsert.map((item) => {
              const record: Record<string, unknown> = { ...item };
              if (table.__name === "auditLogs" && record.id === undefined) {
                record.id = store.auditLogs.length + 1;
                record.createdAt = record.createdAt ?? new Date();
              }
              store[table.__name].push(record);
              return record;
            });
            return {
              returning(fields?: Record<string, MockColumn>) {
                return Promise.resolve(
                  inserted.map((r) => projectRow(r, fields)),
                );
              },
              then<TResult1 = void, TResult2 = never>(
                onfulfilled?:
                  | ((value: void) => TResult1 | PromiseLike<TResult1>)
                  | null,
                onrejected?:
                  | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
                  | null,
              ) {
                return Promise.resolve(undefined).then(onfulfilled, onrejected);
              },
            };
          },
        };
      },

      update(table: MockTable) {
        return {
          set(patch: Record<string, unknown>) {
            return {
              where(expr: unknown): FakeMutationResult {
                const updated: Record<string, unknown>[] = [];
                for (const row of store[table.__name]) {
                  if (evaluateDrizzlePredicate(expr, row)) {
                    Object.assign(row, patch);
                    updated.push(row);
                  }
                }
                return {
                  returning(fields?: Record<string, MockColumn>) {
                    return Promise.resolve(
                      updated.map((r) => projectRow(r, fields)),
                    );
                  },
                  then<TResult1 = void, TResult2 = never>(
                    onfulfilled?:
                      | ((value: void) => TResult1 | PromiseLike<TResult1>)
                      | null,
                    onrejected?:
                      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
                      | null,
                  ) {
                    return Promise.resolve(undefined).then(
                      onfulfilled,
                      onrejected,
                    );
                  },
                };
              },
            };
          },
        };
      },

      delete(table: MockTable) {
        return {
          where(expr: unknown): FakeMutationResult {
            const kept: Record<string, unknown>[] = [];
            const removed: Record<string, unknown>[] = [];
            for (const row of store[table.__name]) {
              if (evaluateDrizzlePredicate(expr, row)) {
                removed.push(row);
              } else {
                kept.push(row);
              }
            }
            store[table.__name] = kept;
            return {
              returning(fields?: Record<string, MockColumn>) {
                return Promise.resolve(
                  removed.map((r) => projectRow(r, fields)),
                );
              },
              then<TResult1 = void, TResult2 = never>(
                onfulfilled?:
                  | ((value: void) => TResult1 | PromiseLike<TResult1>)
                  | null,
                onrejected?:
                  | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
                  | null,
              ) {
                return Promise.resolve(undefined).then(onfulfilled, onrejected);
              },
            };
          },
        };
      },

      async transaction<T>(
        cb: (tx: FakeDbExecutor) => Promise<T>,
      ): Promise<T> {
        const snapshot: InMemoryStore = {
          users: store.users.map((r) => ({ ...r })),
          sessions: store.sessions.map((r) => ({ ...r })),
          accounts: store.accounts.map((r) => ({ ...r })),
          auditLogs: store.auditLogs.map((r) => ({ ...r })),
        };
        try {
          return await cb(executor);
        } catch (err) {
          store.users = snapshot.users;
          store.sessions = snapshot.sessions;
          store.accounts = snapshot.accounts;
          store.auditLogs = snapshot.auditLogs;
          throw err;
        }
      },
    };

    return executor;
  }

  const fakeDb = createFakeDbExecutor();

  const dbProxy = new Proxy(fakeDb as unknown as Record<string, unknown>, {
    get(target, prop, receiver) {
      if (liveDbDelegate) {
        const val = Reflect.get(liveDbDelegate, prop, liveDbDelegate);
        return typeof val === "function" ? val.bind(liveDbDelegate) : val;
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  return {
    store,
    mockTables,
    dbProxy,
    resetStore,
    setLiveDelegates(
      db: Record<string, unknown> | null,
      schema: Partial<Record<TableName, object>> | null,
    ) {
      liveDbDelegate = db;
      liveSchemaDelegate = schema;
    },
  };
});

vi.mock("@/db", () => ({
  db: hoisted.dbProxy,
}));

vi.mock("@/db/schema", () => ({
  USER_ROLES: [
    "PRESIDENT_ADMIN",
    "SECRETARY",
    "TREASURER",
    "COLLECTOR",
    "AUDITOR",
  ] as const,
  users: hoisted.mockTables.users,
  sessions: hoisted.mockTables.sessions,
  accounts: hoisted.mockTables.accounts,
  auditLogs: hoisted.mockTables.auditLogs,
  authSchema: {
    user: hoisted.mockTables.users,
    session: hoisted.mockTables.sessions,
    account: hoisted.mockTables.accounts,
    verification: {},
    twoFactor: {},
    rateLimit: {},
  },
}));

vi.mock("better-auth/adapters/drizzle", async () => {
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  return {
    drizzleAdapter: vi.fn(() => memoryAdapter({})),
  };
});

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import {
  createUserAction,
  listUsersAction,
  toggleUserActiveAction,
  updateOwnPasswordAction,
  updateUserRoleAction,
} from "@/actions/user.actions";
import { AUTH_RATE_LIMIT_CONFIG, auth, SESSION_CONFIG } from "@/lib/auth";
import { mahalluAuthRoles } from "@/lib/auth-access";
import {
  hashIp,
  requireSession,
  setSessionDependenciesForTesting,
} from "@/lib/session";

const { store, resetStore, setLiveDelegates } = hoisted;

const VALID_STRONG_PASSWORD = "Mahallu!Secure2026#A";
const SECOND_STRONG_PASSWORD = "Mahallu!Rotated2026#B";

async function seedMockUser(params: {
  id: string;
  username: string;
  email: string;
  name: string;
  role: Role;
  password?: string;
  isActive?: boolean;
  banned?: boolean;
  collectorCode?: string | null;
}): Promise<void> {
  const now = new Date();
  const passwordHash = await hashPassword(
    params.password ?? VALID_STRONG_PASSWORD,
  );
  store.users.push({
    id: params.id,
    name: params.name,
    email: params.email,
    emailVerified: true,
    image: null,
    username: params.username,
    displayUsername: params.username,
    role: params.role,
    banned: params.banned ?? false,
    banReason: null,
    banExpires: null,
    twoFactorEnabled: false,
    collectorCode: params.collectorCode ?? null,
    isActive: params.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  });

  store.accounts.push({
    id: `acc-${params.id}`,
    accountId: params.id,
    providerId: "credential",
    userId: params.id,
    password: passwordHash,
    createdAt: now,
    updatedAt: now,
  });
}

function seedMockSession(params: {
  id: string;
  userId: string;
  expiresAt?: Date;
}): void {
  const now = new Date();
  store.sessions.push({
    id: params.id,
    userId: params.userId,
    token: `tok-${params.id}`,
    expiresAt: params.expiresAt ?? new Date(Date.now() + 8 * 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
    ipAddress: "127.0.0.1",
    userAgent: "vitest",
    impersonatedBy: null,
  });
}

function authenticateAs(userId: string | null, sessionId: string | null): void {
  setSessionDependenciesForTesting({
    async getRawSession() {
      if (!userId || !sessionId) {
        return null;
      }
      return {
        session: { id: sessionId, userId },
        user: { id: userId },
      };
    },
    async findUserById(id: string) {
      const row = store.users.find((u) => u.id === id);
      if (!row) return null;
      return {
        id: String(row.id),
        username: (row.username as string | null) ?? null,
        email: String(row.email),
        name: String(row.name),
        role: String(row.role),
        collectorCode: (row.collectorCode as string | null) ?? null,
        isActive: Boolean(row.isActive),
        banned: Boolean(row.banned),
      };
    },
    async findSessionById(id: string) {
      const row = store.sessions.find((s) => s.id === id);
      if (!row) return null;
      return {
        id: String(row.id),
        userId: String(row.userId),
        expiresAt: row.expiresAt as Date,
      };
    },
    async getClientIp() {
      return "203.0.113.42";
    },
  });
}

describe("Wave 1 Security Hardening: Runtime Guard, Headers & Auth Config", () => {
  it("assertSecureRuntimeEnv() throws FatalSecurityError when NODE_TLS_REJECT_UNAUTHORIZED=0", () => {
    expect(() =>
      assertSecureRuntimeEnv({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
    ).toThrow(FatalSecurityError);
    expect(() =>
      assertSecureRuntimeEnv({ NODE_TLS_REJECT_UNAUTHORIZED: "1" }),
    ).not.toThrow();
    expect(() => assertSecureRuntimeEnv({})).not.toThrow();
  });

  it("AUTH_RATE_LIMIT_CONFIG enforces 5 attempts per 900s window backed by PostgreSQL database storage", () => {
    expect(auth).toBeDefined();
    expect(Object.keys(mahalluAuthRoles).sort()).toEqual([...ALL_ROLES].sort());
    expect(AUTH_RATE_LIMIT_CONFIG).toEqual({
      enabled: true,
      window: 900,
      max: 5,
      storage: "database",
    });

    expect(SESSION_CONFIG).toEqual({
      expiresIn: 8 * 60 * 60,
      updateAge: 30 * 60,
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    });
  });

  it("next.config.ts emits all mandatory security headers and disables X-Powered-By", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");

    const headerRules = await nextConfig.headers!();
    const globalRule = headerRules.find((r) => r.source === "/(.*)");
    expect(globalRule).toBeDefined();

    const byKey = new Map(
      globalRule!.headers.map((h) => [h.key.toLowerCase(), h.value]),
    );

    const csp = byKey.get("content-security-policy");
    expect(csp).toBeDefined();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");

    expect(byKey.get("strict-transport-security")).toContain("max-age=");
    expect(byKey.get("x-frame-options")).toBe("DENY");
    expect(byKey.get("x-content-type-options")).toBe("nosniff");
    expect(byKey.get("referrer-policy")).toBe("no-referrer");
    expect(byKey.get("permissions-policy")).toBeDefined();
  });

  it("hashIp() produces salted SHA-256 hashes for DPDP minimization without storing raw IPs", () => {
    expect(hashIp(null)).toBeNull();
    expect(hashIp("   ")).toBeNull();

    const hashed = hashIp("203.0.113.42, 10.0.0.1");
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).not.toContain("203.0.113.42");
    expect(hashed).toBe(hashIp("203.0.113.42"));
  });
});

describe("Next.js 16 Edge Proxy & Open Redirect Guard (src/proxy.ts)", () => {
  it("sanitizes unsafe open-redirect candidates while preserving safe relative paths", () => {
    expect(sanitizeRedirectPath("/users")).toBe("/users");
    expect(sanitizeRedirectPath("/members?ward=2&page=3")).toBe(
      "/members?ward=2&page=3",
    );

    expect(sanitizeRedirectPath("//evil.example/phish")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe(
      "/dashboard",
    );
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/dashboard");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/login")).toBe("/dashboard");
    expect(sanitizeRedirectPath("")).toBe("/dashboard");
    expect(sanitizeRedirectPath(null)).toBe("/dashboard");
  });

  it("redirects unauthenticated requests on every protected route to /login?next=<safePath>", () => {
    for (const prefix of PROTECTED_ROUTE_PREFIXES) {
      const req = new NextRequest(`http://localhost:3000${prefix}`);
      const res = proxy(req);

      expect(res.status).toBe(307);
      const location = res.headers.get("location");
      expect(location).not.toBeNull();
      const target = new URL(location!);
      expect(target.pathname).toBe("/login");
      expect(target.searchParams.get("next")).toBe(prefix);
    }
  });

  it("allows protected routes when Better Auth session cookie is present", () => {
    const reqStandard = new NextRequest("http://localhost:3000/users", {
      headers: { cookie: "better-auth.session_token=valid-token-123" },
    });
    expect(proxy(reqStandard).status).toBe(200);

    const reqSecure = new NextRequest(
      "http://localhost:3000/settings/security",
      {
        headers: {
          cookie: "__Secure-better-auth.session_token=valid-token-456",
        },
      },
    );
    expect(proxy(reqSecure).status).toBe(200);
  });

  it("permits public routes (/login, /api/auth/*, /_next/*, /favicon.ico) without cookies", () => {
    for (const path of [
      "/login",
      "/api/auth/sign-in/email",
      "/_next/static/chunk.js",
      "/favicon.ico",
    ]) {
      const req = new NextRequest(`http://localhost:3000${path}`);
      const res = proxy(req);
      expect(res.status).toBe(200);
    }
  });
});

describe("5-Role RBAC Matrix & Helpers (src/lib/rbac.ts)", () => {
  it("defines bilingual EN + ML metadata for all 5 locked roles", () => {
    expect(ALL_ROLES).toEqual([
      "PRESIDENT_ADMIN",
      "SECRETARY",
      "TREASURER",
      "COLLECTOR",
      "AUDITOR",
    ]);

    for (const role of ALL_ROLES) {
      expect(ROLE_LABELS[role].en.length).toBeGreaterThan(0);
      expect(ROLE_LABELS[role].ml.length).toBeGreaterThan(0);
    }
  });

  it("enforces locked RBAC permissions across all 5 roles", () => {
    expect(isRoleAllowed("PRESIDENT_ADMIN", ["PRESIDENT_ADMIN"])).toBe(true);
    expect(isRoleAllowed("COLLECTOR", ["PRESIDENT_ADMIN"])).toBe(false);
    expect(isRoleAllowed("UNKNOWN_ROLE", ALL_ROLES)).toBe(false);
    expect(isRoleAllowed(null, ALL_ROLES)).toBe(false);

    expect(canRolePerform("COLLECTOR", "receipts.create")).toBe(true);
    expect(canRolePerform("COLLECTOR", "receipts.void")).toBe(false);
    expect(canRolePerform("TREASURER", "receipts.void")).toBe(true);
    expect(canRolePerform("AUDITOR", "receipts.create")).toBe(false);
    expect(canRolePerform("AUDITOR", "auditLogs.read")).toBe(true);
    expect(RBAC_PERMISSIONS["users.create"]).toEqual(["PRESIDENT_ADMIN"]);
  });
});

describe("Server Actions Auth, 5-Role RBAC, Validation & Session Revocation", () => {
  beforeEach(async () => {
    setLiveDelegates(null, null);
    resetStore();
    await seedMockUser({
      id: "user-admin-1",
      username: "president",
      email: "president@mahallu.test",
      name: "President Admin",
      role: "PRESIDENT_ADMIN",
    });
    await seedMockUser({
      id: "user-sec-1",
      username: "secretary",
      email: "secretary@mahallu.test",
      name: "Committee Secretary",
      role: "SECRETARY",
    });
    await seedMockUser({
      id: "user-tr-1",
      username: "treasurer",
      email: "treasurer@mahallu.test",
      name: "Committee Treasurer",
      role: "TREASURER",
    });
    await seedMockUser({
      id: "user-col-1",
      username: "collector1",
      email: "collector1@mahallu.test",
      name: "Ward 1 Collector",
      role: "COLLECTOR",
      collectorCode: "COL-01",
    });
    await seedMockUser({
      id: "user-aud-1",
      username: "auditor",
      email: "auditor@mahallu.test",
      name: "Internal Auditor",
      role: "AUDITOR",
    });

    seedMockSession({ id: "sess-admin-1", userId: "user-admin-1" });
    seedMockSession({ id: "sess-sec-1", userId: "user-sec-1" });
    seedMockSession({ id: "sess-tr-1", userId: "user-tr-1" });
    seedMockSession({ id: "sess-col-1", userId: "user-col-1" });
    seedMockSession({ id: "sess-col-2", userId: "user-col-1" });
    seedMockSession({ id: "sess-aud-1", userId: "user-aud-1" });
  });

  afterEach(() => {
    setSessionDependenciesForTesting(null);
    setLiveDelegates(null, null);
  });

  it("rejects EVERY Wave 1 Server Action with 401 UNAUTHORIZED when unauthenticated", async () => {
    authenticateAs(null, null);

    const listRes = await listUsersAction();
    expect(listRes.ok).toBe(false);
    if (!listRes.ok) expect(listRes.error.code).toBe("UNAUTHORIZED");

    const createRes = await createUserAction({
      username: "new.member",
      email: "new@mahallu.test",
      name: "New Officer",
      role: "COLLECTOR",
      password: VALID_STRONG_PASSWORD,
    });
    expect(createRes.ok).toBe(false);
    if (!createRes.ok) expect(createRes.error.code).toBe("UNAUTHORIZED");

    const roleRes = await updateUserRoleAction({
      userId: "user-col-1",
      role: "SECRETARY",
    });
    expect(roleRes.ok).toBe(false);
    if (!roleRes.ok) expect(roleRes.error.code).toBe("UNAUTHORIZED");

    const toggleRes = await toggleUserActiveAction({
      userId: "user-col-1",
      isActive: false,
    });
    expect(toggleRes.ok).toBe(false);
    if (!toggleRes.ok) expect(toggleRes.error.code).toBe("UNAUTHORIZED");

    const pwdRes = await updateOwnPasswordAction({
      currentPassword: VALID_STRONG_PASSWORD,
      newPassword: SECOND_STRONG_PASSWORD,
    });
    expect(pwdRes.ok).toBe(false);
    if (!pwdRes.ok) expect(pwdRes.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects expired, revoked, disabled, or banned sessions immediately in requireSession()", async () => {
    // 1. Revoked session (missing from DB even if cookie cache presented it)
    authenticateAs("user-admin-1", "sess-nonexistent");
    const revokedRes = await requireSession(["PRESIDENT_ADMIN"]);
    expect(revokedRes.ok).toBe(false);
    if (!revokedRes.ok) expect(revokedRes.error.code).toBe("UNAUTHORIZED");

    // 2. Expired session in DB
    seedMockSession({
      id: "sess-expired",
      userId: "user-admin-1",
      expiresAt: new Date(Date.now() - 60_000),
    });
    authenticateAs("user-admin-1", "sess-expired");
    const expiredRes = await requireSession(["PRESIDENT_ADMIN"]);
    expect(expiredRes.ok).toBe(false);
    if (!expiredRes.ok) expect(expiredRes.error.code).toBe("UNAUTHORIZED");

    // 3. Disabled user (isActive = false, banned = true)
    await seedMockUser({
      id: "user-disabled",
      username: "disabled.user",
      email: "disabled@mahallu.test",
      name: "Disabled Officer",
      role: "COLLECTOR",
      isActive: false,
      banned: true,
    });
    seedMockSession({ id: "sess-disabled", userId: "user-disabled" });
    authenticateAs("user-disabled", "sess-disabled");
    const disabledRes = await requireSession();
    expect(disabledRes.ok).toBe(false);
    if (!disabledRes.ok) expect(disabledRes.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects SECRETARY, TREASURER, COLLECTOR, and AUDITOR with 403 FORBIDDEN on all PRESIDENT_ADMIN user actions", async () => {
    const nonAdminFixtures = [
      { role: "SECRETARY", userId: "user-sec-1", sessionId: "sess-sec-1" },
      { role: "TREASURER", userId: "user-tr-1", sessionId: "sess-tr-1" },
      { role: "COLLECTOR", userId: "user-col-1", sessionId: "sess-col-1" },
      { role: "AUDITOR", userId: "user-aud-1", sessionId: "sess-aud-1" },
    ] as const;

    for (const fixture of nonAdminFixtures) {
      authenticateAs(fixture.userId, fixture.sessionId);

      const listRes = await listUsersAction();
      expect(listRes.ok, `${fixture.role} listUsersAction`).toBe(false);
      if (!listRes.ok) expect(listRes.error.code).toBe("FORBIDDEN");

      const createRes = await createUserAction({
        username: `unauth.${fixture.role.toLowerCase()}`,
        email: `unauth.${fixture.role.toLowerCase()}@mahallu.test`,
        name: "Unauthorized Attempt",
        role: "COLLECTOR",
        password: VALID_STRONG_PASSWORD,
      });
      expect(createRes.ok, `${fixture.role} createUserAction`).toBe(false);
      if (!createRes.ok) expect(createRes.error.code).toBe("FORBIDDEN");

      const roleRes = await updateUserRoleAction({
        userId: "user-col-1",
        role: "PRESIDENT_ADMIN",
      });
      expect(roleRes.ok, `${fixture.role} updateUserRoleAction`).toBe(false);
      if (!roleRes.ok) expect(roleRes.error.code).toBe("FORBIDDEN");

      const toggleRes = await toggleUserActiveAction({
        userId: "user-admin-1",
        isActive: false,
      });
      expect(toggleRes.ok, `${fixture.role} toggleUserActiveAction`).toBe(
        false,
      );
      if (!toggleRes.ok) expect(toggleRes.error.code).toBe("FORBIDDEN");
    }
  });

  it("validates createUserAction inputs strictly (weak password, invalid username, invalid role) and never leaks password hashes", async () => {
    authenticateAs("user-admin-1", "sess-admin-1");

    const weakPwdRes = await createUserAction({
      username: "collector.two",
      email: "col2@mahallu.test",
      name: "Collector Two",
      role: "COLLECTOR",
      password: "Short!1a",
    });
    expect(weakPwdRes.ok).toBe(false);
    if (!weakPwdRes.ok) {
      expect(weakPwdRes.error.code).toBe("VALIDATION_ERROR");
      expect(weakPwdRes.error.fieldErrors?.password).toBeDefined();
    }

    const badUsernameRes = await createUserAction({
      username: "Bad User!",
      email: "col2@mahallu.test",
      name: "Collector Two",
      role: "COLLECTOR",
      password: VALID_STRONG_PASSWORD,
    });
    expect(badUsernameRes.ok).toBe(false);
    if (!badUsernameRes.ok) {
      expect(badUsernameRes.error.code).toBe("VALIDATION_ERROR");
      expect(badUsernameRes.error.fieldErrors?.username).toBeDefined();
    }

    const badRoleRes = await createUserAction({
      username: "collector.two",
      email: "col2@mahallu.test",
      name: "Collector Two",
      role: "SUPERADMIN",
      password: VALID_STRONG_PASSWORD,
    });
    expect(badRoleRes.ok).toBe(false);
    if (!badRoleRes.ok) {
      expect(badRoleRes.error.code).toBe("VALIDATION_ERROR");
      expect(badRoleRes.error.fieldErrors?.role).toBeDefined();
    }

    const validRes = await createUserAction({
      username: "collector.two",
      email: "Col2@Mahallu.Test",
      name: "Collector Two",
      role: "COLLECTOR",
      collectorCode: "col-02",
      password: VALID_STRONG_PASSWORD,
    });
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.data.email).toBe("col2@mahallu.test");
      expect(validRes.data.collectorCode).toBe("COL-02");
      expect("password" in validRes.data).toBe(false);

      const createdAccount = store.accounts.find(
        (a) => a.userId === validRes.data.id && a.providerId === "credential",
      );
      expect(createdAccount).toBeDefined();
      expect(createdAccount!.password).not.toBe(VALID_STRONG_PASSWORD);
      expect(
        await verifyPassword({
          hash: String(createdAccount!.password),
          password: VALID_STRONG_PASSWORD,
        }),
      ).toBe(true);

      const audit = store.auditLogs.find(
        (l) => l.action === "USER_CREATED" && l.entityId === validRes.data.id,
      );
      expect(audit).toBeDefined();
      expect(JSON.stringify(audit!.afterState)).not.toContain(
        VALID_STRONG_PASSWORD,
      );
    }

    const duplicateRes = await createUserAction({
      username: "collector.two",
      email: "other@mahallu.test",
      name: "Duplicate Collector",
      role: "COLLECTOR",
      password: VALID_STRONG_PASSWORD,
    });
    expect(duplicateRes.ok).toBe(false);
    if (!duplicateRes.ok) {
      expect(duplicateRes.error.code).toBe("CONFLICT");
    }

    const listRes = await listUsersAction();
    expect(listRes.ok).toBe(true);
    if (listRes.ok) {
      expect(listRes.data.length).toBeGreaterThanOrEqual(6);
      for (const item of listRes.data) {
        expect("password" in item).toBe(false);
        expect("token" in item).toBe(false);
      }
    }
  });

  it("prevents demoting the last active PRESIDENT_ADMIN and revokes all target sessions on role change", async () => {
    authenticateAs("user-admin-1", "sess-admin-1");

    const lastAdminRes = await updateUserRoleAction({
      userId: "user-admin-1",
      role: "SECRETARY",
    });
    expect(lastAdminRes.ok).toBe(false);
    if (!lastAdminRes.ok) {
      expect(lastAdminRes.error.code).toBe("CONFLICT");
    }

    expect(
      store.sessions.filter((s) => s.userId === "user-col-1").length,
    ).toBe(2);

    const roleChangeRes = await updateUserRoleAction({
      userId: "user-col-1",
      role: "TREASURER",
    });
    expect(roleChangeRes.ok).toBe(true);
    if (roleChangeRes.ok) {
      expect(roleChangeRes.data.role).toBe("TREASURER");
      expect(roleChangeRes.data.revokedSessionsCount).toBe(2);
    }

    expect(
      store.sessions.filter((s) => s.userId === "user-col-1").length,
    ).toBe(0);

    const audit = store.auditLogs.find(
      (l) => l.action === "USER_ROLE_CHANGED" && l.entityId === "user-col-1",
    );
    expect(audit).toBeDefined();
    expect(audit!.beforeState).toEqual({ role: "COLLECTOR" });
    expect(audit!.afterState).toEqual({
      role: "TREASURER",
      sessionsRevoked: 2,
    });
  });

  it("prevents self-deactivation and revokes all target sessions immediately when disabling a user", async () => {
    authenticateAs("user-admin-1", "sess-admin-1");

    const selfDisableRes = await toggleUserActiveAction({
      userId: "user-admin-1",
      isActive: false,
    });
    expect(selfDisableRes.ok).toBe(false);
    if (!selfDisableRes.ok) {
      expect(selfDisableRes.error.code).toBe("CONFLICT");
    }

    const disableRes = await toggleUserActiveAction({
      userId: "user-col-1",
      isActive: false,
      reason: "Left committee term",
    });
    expect(disableRes.ok).toBe(true);
    if (disableRes.ok) {
      expect(disableRes.data.isActive).toBe(false);
      expect(disableRes.data.revokedSessionsCount).toBe(2);
    }

    const updatedUser = store.users.find((u) => u.id === "user-col-1");
    expect(updatedUser?.isActive).toBe(false);
    expect(updatedUser?.banned).toBe(true);
    expect(
      store.sessions.filter((s) => s.userId === "user-col-1").length,
    ).toBe(0);

    authenticateAs("user-col-1", "sess-col-1");
    const postDisableCheck = await requireSession();
    expect(postDisableCheck.ok).toBe(false);
    if (!postDisableCheck.ok) {
      expect(postDisableCheck.error.code).toBe("UNAUTHORIZED");
    }

    const audit = store.auditLogs.find(
      (l) => l.action === "USER_DISABLED" && l.entityId === "user-col-1",
    );
    expect(audit).toBeDefined();
  });

  it("allows all roles to change their own password, verifies current hash, and revokes all OTHER sessions server-side", async () => {
    authenticateAs("user-col-1", "sess-col-1");

    const wrongCurrent = await updateOwnPasswordAction({
      currentPassword: "WrongPassword!999",
      newPassword: SECOND_STRONG_PASSWORD,
    });
    expect(wrongCurrent.ok).toBe(false);
    if (!wrongCurrent.ok) {
      expect(wrongCurrent.error.code).toBe("VALIDATION_ERROR");
      expect(wrongCurrent.error.fieldErrors?.currentPassword).toBeDefined();
    }

    const weakNew = await updateOwnPasswordAction({
      currentPassword: VALID_STRONG_PASSWORD,
      newPassword: "weak",
    });
    expect(weakNew.ok).toBe(false);
    if (!weakNew.ok) {
      expect(weakNew.error.code).toBe("VALIDATION_ERROR");
      expect(weakNew.error.fieldErrors?.newPassword).toBeDefined();
    }

    const okChange = await updateOwnPasswordAction({
      currentPassword: VALID_STRONG_PASSWORD,
      newPassword: SECOND_STRONG_PASSWORD,
      confirmPassword: SECOND_STRONG_PASSWORD,
    });
    expect(okChange.ok).toBe(true);
    if (okChange.ok) {
      expect(okChange.data.revokedOtherSessionsCount).toBe(1);
    }

    const remainingSessions = store.sessions.filter(
      (s) => s.userId === "user-col-1",
    );
    expect(remainingSessions.map((s) => s.id)).toEqual(["sess-col-1"]);

    const credAcc = store.accounts.find(
      (a) => a.userId === "user-col-1" && a.providerId === "credential",
    );
    expect(credAcc).toBeDefined();
    expect(
      await verifyPassword({
        hash: String(credAcc!.password),
        password: SECOND_STRONG_PASSWORD,
      }),
    ).toBe(true);
    expect(
      await verifyPassword({
        hash: String(credAcc!.password),
        password: VALID_STRONG_PASSWORD,
      }),
    ).toBe(false);

    authenticateAs("user-col-1", "sess-col-2");
    const otherDeviceRes = await requireSession();
    expect(otherDeviceRes.ok).toBe(false);
    if (!otherDeviceRes.ok) {
      expect(otherDeviceRes.error.code).toBe("UNAUTHORIZED");
    }

    const audit = store.auditLogs.find(
      (l) =>
        l.action === "USER_PASSWORD_CHANGED" && l.entityId === "user-col-1",
    );
    expect(audit).toBeDefined();
    expect(JSON.stringify(audit)).not.toContain(SECOND_STRONG_PASSWORD);
  });
});

// ============================================================================
// Live PostgreSQL 18 Integration Suite (runs when TEST_DATABASE_URL is set)
// ============================================================================
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "Live PostgreSQL 18 Auth & Session Revocation Integration",
  () => {
    it("persists session revocation and audit logs in real PostgreSQL on password change and disable", async () => {
      const { Pool } = await import("pg");
      const { drizzle } = await import("drizzle-orm/node-postgres");
      const { eq } = await import("drizzle-orm");
      const realSchema = await vi.importActual<Record<string, unknown>>(
        "@/db/schema",
      );

      const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
      const liveDb = drizzle(pool, { schema: realSchema });

      const realUsers = realSchema.users as object;
      const realSessions = realSchema.sessions as object;
      const realAccounts = realSchema.accounts as object;
      const realAuditLogs = realSchema.auditLogs as object;

      const suffix = globalThis.crypto.randomUUID().slice(0, 8);
      const adminId = `pg-admin-${suffix}`;
      const targetId = `pg-col-${suffix}`;
      const adminSessId = `pg-sess-admin-${suffix}`;
      const targetSess1 = `pg-sess-col1-${suffix}`;
      const targetSess2 = `pg-sess-col2-${suffix}`;
      const now = new Date();
      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);

      try {
        setLiveDelegates(liveDb as unknown as Record<string, unknown>, {
          users: realUsers,
          sessions: realSessions,
          accounts: realAccounts,
          auditLogs: realAuditLogs,
        });

        const initialHash = await hashPassword(VALID_STRONG_PASSWORD);

        await liveDb.insert(realUsers as never).values([
          {
            id: adminId,
            name: "PG Integration Admin",
            email: `pg.admin.${suffix}@mahallu.test`,
            emailVerified: true,
            username: `pg.admin.${suffix}`,
            displayUsername: `pg.admin.${suffix}`,
            role: "PRESIDENT_ADMIN",
            banned: false,
            twoFactorEnabled: false,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: targetId,
            name: "PG Integration Collector",
            email: `pg.col.${suffix}@mahallu.test`,
            emailVerified: true,
            username: `pg.col.${suffix}`,
            displayUsername: `pg.col.${suffix}`,
            role: "COLLECTOR",
            banned: false,
            twoFactorEnabled: false,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        ] as never);

        await liveDb.insert(realAccounts as never).values({
          id: `pg-acc-${suffix}`,
          accountId: targetId,
          providerId: "credential",
          userId: targetId,
          password: initialHash,
          createdAt: now,
          updatedAt: now,
        } as never);

        await liveDb.insert(realSessions as never).values([
          {
            id: adminSessId,
            userId: adminId,
            token: `pg-tok-admin-${suffix}`,
            expiresAt,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: targetSess1,
            userId: targetId,
            token: `pg-tok-col1-${suffix}`,
            expiresAt,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: targetSess2,
            userId: targetId,
            token: `pg-tok-col2-${suffix}`,
            expiresAt,
            createdAt: now,
            updatedAt: now,
          },
        ] as never);

        const wireLiveSession = (uid: string, sid: string) => {
          setSessionDependenciesForTesting({
            async getRawSession() {
              return { session: { id: sid, userId: uid }, user: { id: uid } };
            },
            async findUserById(id: string) {
              const rows = await liveDb
                .select()
                .from(realUsers as never)
                .where(eq((realUsers as { id: never }).id, id))
                .limit(1);
              return (rows[0] as never) ?? null;
            },
            async findSessionById(id: string) {
              const rows = await liveDb
                .select()
                .from(realSessions as never)
                .where(eq((realSessions as { id: never }).id, id))
                .limit(1);
              return (rows[0] as never) ?? null;
            },
          });
        };

        // 1. Collector changes own password -> revokes targetSess2, preserves targetSess1
        wireLiveSession(targetId, targetSess1);
        const pwdRes = await updateOwnPasswordAction({
          currentPassword: VALID_STRONG_PASSWORD,
          newPassword: SECOND_STRONG_PASSWORD,
        });
        expect(pwdRes.ok).toBe(true);
        if (pwdRes.ok) {
          expect(pwdRes.data.revokedOtherSessionsCount).toBe(1);
        }

        const afterPwdSessions = await liveDb
          .select()
          .from(realSessions as never)
          .where(eq((realSessions as { userId: never }).userId, targetId));
        expect(afterPwdSessions).toHaveLength(1);
        expect((afterPwdSessions[0] as { id: string }).id).toBe(targetSess1);

        // 2. Admin disables collector -> revokes remaining targetSess1 immediately
        wireLiveSession(adminId, adminSessId);
        const disableRes = await toggleUserActiveAction({
          userId: targetId,
          isActive: false,
          reason: "Integration revocation test",
        });
        expect(disableRes.ok).toBe(true);
        if (disableRes.ok) {
          expect(disableRes.data.revokedSessionsCount).toBe(1);
        }

        const afterDisableSessions = await liveDb
          .select()
          .from(realSessions as never)
          .where(eq((realSessions as { userId: never }).userId, targetId));
        expect(afterDisableSessions).toHaveLength(0);

        // 3. Disabled user's session is rejected immediately by requireSession()
        wireLiveSession(targetId, targetSess1);
        const rejected = await requireSession();
        expect(rejected.ok).toBe(false);
        if (!rejected.ok) {
          expect(rejected.error.code).toBe("UNAUTHORIZED");
        }

        // 4. Verify audit_logs persisted both USER_PASSWORD_CHANGED and USER_DISABLED
        const persistedAudits = await liveDb
          .select()
          .from(realAuditLogs as never)
          .where(eq((realAuditLogs as { entityId: never }).entityId, targetId));
        const actions = persistedAudits.map(
          (row) => (row as { action: string }).action,
        );
        expect(actions).toContain("USER_PASSWORD_CHANGED");
        expect(actions).toContain("USER_DISABLED");
      } finally {
        setSessionDependenciesForTesting(null);
        setLiveDelegates(null, null);
        await pool.end();
      }
    });
  },
);
