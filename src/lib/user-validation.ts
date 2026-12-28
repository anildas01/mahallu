import { z } from "zod";
import { ALL_ROLES, type Role } from "@/lib/rbac";

export const USERNAME_PATTERN = /^[a-z0-9._-]+$/;
export const COLLECTOR_CODE_PATTERN = /^[A-Za-z0-9_-]+$/;

export const strongPasswordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters long.")
  .max(128, "Password must not exceed 128 characters.")
  .refine((val) => /[A-Z]/.test(val), {
    message: "Password must include at least one uppercase letter.",
  })
  .refine((val) => /[a-z]/.test(val), {
    message: "Password must include at least one lowercase letter.",
  })
  .refine((val) => /[0-9]/.test(val), {
    message: "Password must include at least one number.",
  })
  .refine((val) => /[^A-Za-z0-9]/.test(val), {
    message: "Password must include at least one special character.",
  });

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be at most 32 characters.")
    .regex(
      USERNAME_PATTERN,
      "Username may only contain lowercase letters, numbers, dots, underscores, or hyphens.",
    ),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "Email address is too long.")
    .pipe(z.email("Enter a valid email address.")),
  name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(100, "Full name must be at most 100 characters."),
  role: z.enum(ALL_ROLES, {
    error: "Select a valid Mahallu committee role.",
  }),
  collectorCode: z
    .string()
    .trim()
    .max(32, "Collector code must be at most 32 characters.")
    .refine((val) => val.length === 0 || COLLECTOR_CODE_PATTERN.test(val), {
      message:
        "Collector code may only contain letters, numbers, hyphens, or underscores.",
    })
    .optional()
    .transform((val) => (val && val.length > 0 ? val.toUpperCase() : null)),
  password: strongPasswordSchema,
});

export type CreateUserInput = z.input<typeof createUserSchema>;

export const updateUserRoleSchema = z.object({
  userId: z.string().trim().min(1, "User ID is required."),
  role: z.enum(ALL_ROLES, {
    error: "Select a valid Mahallu committee role.",
  }),
});

export type UpdateUserRoleInput = z.input<typeof updateUserRoleSchema>;

export const toggleUserActiveSchema = z.object({
  userId: z.string().trim().min(1, "User ID is required."),
  isActive: z.boolean(),
  reason: z
    .string()
    .trim()
    .max(300, "Reason must be at most 300 characters.")
    .optional(),
});

export type ToggleUserActiveInput = z.input<typeof toggleUserActiveSchema>;

export const updateOwnPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required."),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().optional(),
  })
  .refine(
    (data) =>
      data.confirmPassword === undefined ||
      data.newPassword === data.confirmPassword,
    {
      path: ["confirmPassword"],
      message: "New password and confirmation do not match.",
    },
  )
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from your current password.",
  });

export type UpdateOwnPasswordInput = z.input<typeof updateOwnPasswordSchema>;

export interface SanitizedUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  displayUsername: string | null;
  role: Role;
  collectorCode: string | null;
  isActive: boolean;
  banned: boolean;
  twoFactorEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}
