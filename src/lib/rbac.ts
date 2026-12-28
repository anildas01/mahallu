export const ALL_ROLES = [
  "PRESIDENT_ADMIN",
  "SECRETARY",
  "TREASURER",
  "COLLECTOR",
  "AUDITOR",
] as const;

export type Role = (typeof ALL_ROLES)[number];

export interface RoleLabelMeta {
  en: string;
  ml: string;
  descriptionEn: string;
  descriptionMl: string;
}

export const ROLE_LABELS: Record<Role, RoleLabelMeta> = {
  PRESIDENT_ADMIN: {
    en: "President / Admin",
    ml: "പ്രസിഡന്റ് / അഡ്മിൻ",
    descriptionEn:
      "Full committee governance, user access management, approvals, and ledger control.",
    descriptionMl:
      "പൂർണ്ണ ഭരണാധികാരം, ഉപയോക്തൃ നിയന്ത്രണം, അംഗീകാരങ്ങൾ, കണക്ക് നിയന്ത്രണം.",
  },
  SECRETARY: {
    en: "Secretary",
    ml: "സെക്രട്ടറി",
    descriptionEn:
      "Household and member register management, collections, and committee reports.",
    descriptionMl:
      "കുടുംബ-അംഗത്വ രജിസ്റ്റർ, വരി പിരിവ്, കമ്മിറ്റി റിപ്പോർട്ടുകൾ.",
  },
  TREASURER: {
    en: "Treasurer",
    ml: "ട്രഷറർ",
    descriptionEn:
      "Cashbook authority, receipts, voids, expense vouchers, opening balances, and audit review.",
    descriptionMl:
      "ക്യാഷ്ബുക്ക്, രസീത്, വോയ്ഡ്, ചെലവ് വൗച്ചറുകൾ, പ്രാരംഭ ബാലൻസ്, ഓഡിറ്റ് പരിശോധന.",
  },
  COLLECTOR: {
    en: "Collector",
    ml: "കളക്ടർ",
    descriptionEn:
      "Field monthly vari and fund collections and member lookup (cannot void receipts).",
    descriptionMl:
      "ഫീൽഡ് മാസവരി പിരിവും അംഗങ്ങളുടെ വിവരങ്ങളും (രസീത് വോയ്ഡ് അധികാരമില്ല).",
  },
  AUDITOR: {
    en: "Auditor",
    ml: "ഓഡിറ്റർ",
    descriptionEn:
      "Read-only access to member ledgers, cashbook, dues register, exports, and audit logs.",
    descriptionMl:
      "അംഗങ്ങളുടെ കണക്ക്, ക്യാഷ്ബുക്ക്, കുടിശ്ശിക രജിസ്റ്റർ, ഓഡിറ്റ് ലോഗ് പരിശോധന (റീഡ്-ഒൺലി).",
  },
};

/**
 * Explicit RBAC permission map locked to Shared Contracts v1.1 Section 3.2.
 */
export const RBAC_PERMISSIONS = {
  "users.list": ["PRESIDENT_ADMIN"],
  "users.create": ["PRESIDENT_ADMIN"],
  "users.updateRole": ["PRESIDENT_ADMIN"],
  "users.toggleActive": ["PRESIDENT_ADMIN"],
  "users.updateOwnPassword": ALL_ROLES,

  "orgSettings.update": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER"],

  "members.read": ALL_ROLES,
  "members.create": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER"],
  "members.update": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER"],
  "members.archive": ["PRESIDENT_ADMIN", "SECRETARY"],
  "members.anonymizePii": ["PRESIDENT_ADMIN"],

  "receipts.read": ALL_ROLES,
  "receipts.create": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER", "COLLECTOR"],
  "receipts.createBatch": ["PRESIDENT_ADMIN", "TREASURER", "COLLECTOR"],
  "receipts.void": ["PRESIDENT_ADMIN", "TREASURER"],

  "expenses.create": ["PRESIDENT_ADMIN", "TREASURER"],
  "expenses.void": ["PRESIDENT_ADMIN", "TREASURER"],
  "openingBalances.upsert": ["PRESIDENT_ADMIN", "TREASURER"],

  "reports.dashboard": ALL_ROLES,
  "reports.cashbook": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER", "AUDITOR"],
  "reports.dues": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER", "AUDITOR"],
  "reports.export": ["PRESIDENT_ADMIN", "SECRETARY", "TREASURER", "AUDITOR"],
  "auditLogs.read": ["PRESIDENT_ADMIN", "TREASURER", "AUDITOR"],
} as const satisfies Record<string, readonly Role[]>;

export type RbacPermission = keyof typeof RBAC_PERMISSIONS;

const ROLE_SET: ReadonlySet<string> = new Set(ALL_ROLES);

export function isValidRole(value: unknown): value is Role {
  return typeof value === "string" && ROLE_SET.has(value);
}

/**
 * Checks whether `role` is a valid Mahallu committee role and permitted by `allowedRoles`.
 * When `allowedRoles` is omitted or empty, any valid authenticated role is permitted.
 */
export function isRoleAllowed(
  role: string | null | undefined,
  allowedRoles?: readonly Role[],
): boolean {
  if (!isValidRole(role)) {
    return false;
  }

  if (!allowedRoles || allowedRoles.length === 0) {
    return true;
  }

  return allowedRoles.includes(role);
}

export function canRolePerform(
  role: string | null | undefined,
  permission: RbacPermission,
): boolean {
  return isRoleAllowed(role, RBAC_PERMISSIONS[permission]);
}
