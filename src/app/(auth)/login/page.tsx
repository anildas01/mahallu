import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginPageShell } from "@/components/auth/LoginPageShell";
import { sanitizeRedirectPath } from "@/lib/redirect";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Sign In",
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolvedParams = await searchParams;
  const rawNext = Array.isArray(resolvedParams.next)
    ? resolvedParams.next[0]
    : resolvedParams.next;
  const safeNext = sanitizeRedirectPath(rawNext, "/dashboard");

  const existingSession = await requireSession().catch(() => null);
  if (existingSession?.ok) {
    redirect(safeNext);
  }

  return <LoginPageShell nextPath={safeNext} />;
}
