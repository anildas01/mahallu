import { createAccessControl } from "better-auth/plugins/access";
import {
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import type { Role } from "@/lib/rbac";

export const mahalluAc = createAccessControl(defaultStatements);

/**
 * Better Auth v1.7+ `admin()` plugin access-control roles aligned with the
 * 5 locked Mahallu committee roles (`PRESIDENT_ADMIN`, `SECRETARY`, `TREASURER`,
 * `COLLECTOR`, `AUDITOR`).
 *
 * Notice `user.delete` and `user.impersonate` are intentionally omitted so
 * accounts cannot be hard-deleted (preserving append-only ledger integrity)
 * or impersonated (preserving audit-log non-repudiation).
 */
export const mahalluAuthRoles = {
  PRESIDENT_ADMIN: mahalluAc.newRole({
    user: [
      "create",
      "list",
      "set-role",
      "ban",
      "set-password",
      "set-email",
      "get",
      "update",
    ],
    session: ["list", "revoke", "delete"],
  }),
  SECRETARY: mahalluAc.newRole({
    ...userAc.statements,
  }),
  TREASURER: mahalluAc.newRole({
    ...userAc.statements,
  }),
  COLLECTOR: mahalluAc.newRole({
    ...userAc.statements,
  }),
  AUDITOR: mahalluAc.newRole({
    ...userAc.statements,
  }),
} satisfies Record<Role, ReturnType<typeof mahalluAc.newRole>>;
