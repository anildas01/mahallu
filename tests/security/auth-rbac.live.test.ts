import { hashPassword, verifyPassword } from "better-auth/crypto";
import { eq, inArray } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Route Drizzle singleton strictly to isolated TEST_DATABASE_URL (`mahallu_app` on `mahallu_fund_test`)
const testDbUrl = process.env.TEST_DATABASE_URL;
const testAdminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const originalDatabaseUrl = process.env.DATABASE_URL;

if (testDbUrl) {
  process.env.DATABASE_URL = testDbUrl;
}

import {
  createUserAction,
  toggleUserActiveAction,
  updateOwnPasswordAction,
  updateUserRoleAction,
} from "@/actions/user.actions";
import { closePool, db } from "@/db";
import { accounts, auditLogs, sessions, users } from "@/db/schema";
import {
  requireSession,
  setSessionDependenciesForTesting,
} from "@/lib/session";

const VALID_STRONG_PASSWORD = "Mahallu!Secure2026#A";
const SECOND_STRONG_PASSWORD = "Mahallu!Rotated2026#B";

describe.skipIf(!testDbUrl)(
  "Live PostgreSQL 18 Auth, RBAC & Session Revocation Integration (Unmocked Drizzle + mahallu_app RLS)",
  () => {
    const suffix = globalThis.crypto.randomUUID().slice(0, 8);
    const adminId = `pg-admin-${suffix}`;
    const targetId = `pg-col-${suffix}`;
    const createdIds: string[] = [adminId, targetId];
    const adminSessId = `pg-sess-admin-${suffix}`;
    const targetSess1 = `pg-sess-col1-${suffix}`;
    const targetSess2 = `pg-sess-col2-${suffix}`;

    const wireLiveSession = (uid: string | null, sid: string | null) => {
      setSessionDependenciesForTesting({
        async getRawSession() {
          if (!uid || !sid) return null;
          return { session: { id: sid, userId: uid }, user: { id: uid } };
        },
        async findUserById(id: string) {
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
            .where(eq(users.id, id))
            .limit(1);
          return rows[0] ?? null;
        },
        async findSessionById(id: string) {
          const rows = await db
            .select({
              id: sessions.id,
              userId: sessions.userId,
              expiresAt: sessions.expiresAt,
            })
            .from(sessions)
            .where(eq(sessions.id, id))
            .limit(1);
          return rows[0] ?? null;
        },
      });
    };

    beforeAll(async () => {
      const now = new Date();
      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const initialHash = await hashPassword(VALID_STRONG_PASSWORD);

      await db.insert(users).values([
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
      ]);

      await db.insert(accounts).values({
        id: `pg-acc-${suffix}`,
        accountId: targetId,
        providerId: "credential",
        userId: targetId,
        password: initialHash,
        createdAt: now,
        updatedAt: now,
      });

      await db.insert(sessions).values([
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
      ]);
    });

    afterAll(async () => {
      setSessionDependenciesForTesting(null);
      await closePool();

      if (testAdminUrl) {
        const adminPool = new Pool({ connectionString: testAdminUrl });
        try {
          await adminPool.query(
            `DELETE FROM audit_logs WHERE actor_user_id = ANY($1) OR entity_id = ANY($1)`,
            [createdIds],
          );
          await adminPool.query(`DELETE FROM users WHERE id = ANY($1)`, [
            createdIds,
          ]);
        } finally {
          await adminPool.end();
        }
      }

      if (originalDatabaseUrl !== undefined) {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    });

    it("enforces 401/403 RBAC, password rotation session revocation, role-change revocation, disable revocation, and audit_logs on real PG18 as non-superuser mahallu_app", async () => {
      // 1. Unauthenticated -> 401 UNAUTHORIZED
      wireLiveSession(null, null);
      const unauth = await updateOwnPasswordAction({
        currentPassword: VALID_STRONG_PASSWORD,
        newPassword: SECOND_STRONG_PASSWORD,
      });
      expect(unauth.ok).toBe(false);
      if (!unauth.ok) expect(unauth.error.code).toBe("UNAUTHORIZED");

      // 2. Collector attempting admin-only createUserAction -> 403 FORBIDDEN
      wireLiveSession(targetId, targetSess1);
      const forbidden = await createUserAction({
        username: `unauth.${suffix}`,
        email: `unauth.${suffix}@mahallu.test`,
        name: "Blocked User",
        role: "AUDITOR",
        password: VALID_STRONG_PASSWORD,
      });
      expect(forbidden.ok).toBe(false);
      if (!forbidden.ok) expect(forbidden.error.code).toBe("FORBIDDEN");

      // 3. Collector changes own password -> updates real hash & revokes targetSess2, preserves targetSess1
      const pwdRes = await updateOwnPasswordAction({
        currentPassword: VALID_STRONG_PASSWORD,
        newPassword: SECOND_STRONG_PASSWORD,
      });
      expect(pwdRes.ok).toBe(true);
      if (pwdRes.ok) {
        expect(pwdRes.data.revokedOtherSessionsCount).toBe(1);
      }

      const afterPwdSessions = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.userId, targetId));
      expect(afterPwdSessions.map((s) => s.id)).toEqual([targetSess1]);

      const [updatedAcc] = await db
        .select({ password: accounts.password })
        .from(accounts)
        .where(eq(accounts.userId, targetId));
      expect(
        await verifyPassword({
          hash: updatedAcc!.password!,
          password: SECOND_STRONG_PASSWORD,
        }),
      ).toBe(true);

      // Revoked other-device session targetSess2 is immediately rejected by requireSession()
      wireLiveSession(targetId, targetSess2);
      const revokedSessCheck = await requireSession();
      expect(revokedSessCheck.ok).toBe(false);
      if (!revokedSessCheck.ok) {
        expect(revokedSessCheck.error.code).toBe("UNAUTHORIZED");
      }

      // 4. Admin creates a new Treasurer user in real PG18 via createUserAction
      wireLiveSession(adminId, adminSessId);
      const createdRes = await createUserAction({
        username: `pg.tr.${suffix}`,
        email: `pg.tr.${suffix}@mahallu.test`,
        name: "PG Live Treasurer",
        role: "TREASURER",
        password: VALID_STRONG_PASSWORD,
      });
      expect(createdRes.ok).toBe(true);
      if (createdRes.ok) {
        createdIds.push(createdRes.data.id);
      }

      // 5. Admin changes collector role -> revokes remaining targetSess1 immediately
      const roleRes = await updateUserRoleAction({
        userId: targetId,
        role: "AUDITOR",
      });
      expect(roleRes.ok).toBe(true);
      if (roleRes.ok) {
        expect(roleRes.data.revokedSessionsCount).toBe(1);
      }

      const afterRoleSessions = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.userId, targetId));
      expect(afterRoleSessions).toHaveLength(0);

      // Re-issue a session for targetId and verify disable revokes it immediately
      const targetSess3 = `pg-sess-col3-${suffix}`;
      await db.insert(sessions).values({
        id: targetSess3,
        userId: targetId,
        token: `pg-tok-col3-${suffix}`,
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const disableRes = await toggleUserActiveAction({
        userId: targetId,
        isActive: false,
        reason: "Live PG18 revocation gate check",
      });
      expect(disableRes.ok).toBe(true);
      if (disableRes.ok) {
        expect(disableRes.data.revokedSessionsCount).toBe(1);
      }

      wireLiveSession(targetId, targetSess3);
      const disabledCheck = await requireSession();
      expect(disabledCheck.ok).toBe(false);
      if (!disabledCheck.ok) {
        expect(disabledCheck.error.code).toBe("UNAUTHORIZED");
      }

      // 6. Verify all 4 audit_logs events persisted in real PostgreSQL 18
      const persistedAudits = await db
        .select({ action: auditLogs.action })
        .from(auditLogs)
        .where(inArray(auditLogs.entityId, createdIds));
      const actionNames = persistedAudits.map((r) => r.action);
      expect(actionNames).toContain("USER_PASSWORD_CHANGED");
      expect(actionNames).toContain("USER_CREATED");
      expect(actionNames).toContain("USER_ROLE_CHANGED");
      expect(actionNames).toContain("USER_DISABLED");
    }, 30_000);
  },
);
