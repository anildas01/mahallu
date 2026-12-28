"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { sanitizeRedirectPath } from "@/lib/redirect";

interface LoginFormProps {
  nextPath: string;
}

export function LoginForm({ nextPath }: LoginFormProps) {
  const router = useRouter();
  const { locale } = usePreferences();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage(
        locale === "ml"
          ? "ദയവായി യൂസർനെയിമും പാസ്‌വേഡും നൽകുക."
          : "Please enter your username or email along with your password.",
      );
      return;
    }

    setIsPending(true);

    try {
      const normalized = trimmedIdentifier.toLowerCase();
      const response = normalized.includes("@")
        ? await authClient.signIn.email({
            email: normalized,
            password,
          })
        : await authClient.signIn.username({
            username: normalized,
            password,
          });

      if (response.error) {
        const status = response.error.status;
        if (status === 429) {
          setErrorMessage(
            locale === "ml"
              ? "നിരവധി ശ്രമങ്ങൾ നടന്നു. 15 മിനിറ്റിന് ശേഷം വീണ്ടും ശ്രമിക്കുക."
              : "Too many sign-in attempts. Please wait a few minutes and try again.",
          );
        } else if (
          response.error.code === "BANNED_USER" ||
          response.error.message?.toLowerCase().includes("banned")
        ) {
          setErrorMessage(
            locale === "ml"
              ? "ഈ അക്കൗണ്ട് താൽക്കാലികമായി നിർത്തിവച്ചിരിക്കുന്നു."
              : "This committee account is currently inactive. Contact the President.",
          );
        } else {
          setErrorMessage(
            locale === "ml"
              ? "യൂസർനെയിമോ പാസ്‌വേഡോ തെറ്റാണ്. ദയവായി പരിശോധിക്കുക."
              : "Incorrect username or password. Please check and try again.",
          );
        }
        setIsPending(false);
        return;
      }

      const safeDestination = sanitizeRedirectPath(nextPath, "/dashboard");
      toast.success(
        locale === "ml"
          ? "മഹല്ല് ഫണ്ടിലേക്ക് സ്വാഗതം."
          : "Signed in to Mahallu Fund.",
      );
      router.replace(safeDestination);
      router.refresh();
    } catch {
      setErrorMessage(
        locale === "ml"
          ? "കണക്ഷൻ തകരാറുണ്ടായി. ദയവായി വീണ്ടും ശ്രമിക്കുക."
          : "Unable to sign in right now. Please try again.",
      );
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <Label
          htmlFor="login-identifier"
          className="text-sm font-medium text-foreground"
        >
          {locale === "ml" ? "യൂസർനെയിം അല്ലെങ്കിൽ ഇമെയിൽ" : "Username or Email"}
        </Label>
        <Input
          id="login-identifier"
          name="identifier"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          disabled={isPending}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder={
            locale === "ml"
              ? "ഉദാ: president അല്ലെങ്കിൽ treasurer"
              : "e.g. president or treasurer@mahallu.org"
          }
          aria-invalid={errorMessage !== null}
          className="h-11"
        />
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor="login-password"
          className="text-sm font-medium text-foreground"
        >
          {locale === "ml" ? "പാസ്‌വേഡ്" : "Password"}
        </Label>
        <div className="relative">
          <Input
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            disabled={isPending}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            className="h-11 pr-11"
            aria-invalid={errorMessage !== null}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={isPending}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
          >
            {showPassword ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <Button
        type="submit"
        size="lg"
        className="h-11 w-full text-sm font-semibold"
        disabled={isPending}
        aria-busy={isPending}
      >
        {isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>
              {locale === "ml" ? "പ്രവേശിക്കുന്നു…" : "Signing in…"}
            </span>
          </>
        ) : (
          <>
            <span>{locale === "ml" ? "ലോഗിൻ ചെയ്യുക" : "Sign In"}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </>
        )}
      </Button>
    </form>
  );
}
