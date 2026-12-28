"use client";

import {
  adminClient,
  twoFactorClient,
  usernameClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { mahalluAc, mahalluAuthRoles } from "@/lib/auth-access";

export const authClient = createAuthClient({
  plugins: [
    usernameClient(),
    adminClient({
      ac: mahalluAc,
      roles: mahalluAuthRoles,
    }),
    twoFactorClient(),
  ],
});

export const { signIn, signOut, useSession } = authClient;
