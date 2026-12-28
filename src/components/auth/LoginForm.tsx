"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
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
        "Enter your committee username or email along with your password.",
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
            "Too many sign-in attempts. Please wait 15 minutes before trying again.",
          );
        } else if (
          response.error.code === "BANNED_USER" ||
          response.error.message?.toLowerCase().includes("banned")
        ) {
          setErrorMessage(
            "This committee account has been disabled. Contact the President / Admin.",
          );
        } else {
          setErrorMessage(
            "Invalid username/email or password. Verify your credentials and try again.",
          );
        }
        setIsPending(false);
        return;
      }

      const safeDestination = sanitizeRedirectPath(nextPath, "/dashboard");
      toast.success("Signed in to Mahallu Fund.");
      router.replace(safeDestination);
      router.refresh();
    } catch {
      setErrorMessage(
        "Unable to reach the authentication service. Please try again.",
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
          className="flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="login-identifier">
          <span>Username or Email</span>
          <span className="lang-ml text-xs font-normal text-muted-foreground">
            (യൂസർനെയിം / ഇമെയിൽ)
          </span>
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
          placeholder="committee.member or member@mahallu.org"
          aria-invalid={errorMessage !== null}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="login-password">
          <span>Password</span>
          <span className="lang-ml text-xs font-normal text-muted-foreground">
            (പാസ്‌വേഡ്)
          </span>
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
            className="pr-12"
            aria-invalid={errorMessage !== null}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={isPending}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute top-1/2 right-1 inline-flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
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
        className="w-full"
        disabled={isPending}
        aria-busy={isPending}
      >
        {isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Signing in…
          </>
        ) : (
          <>
            <LogIn className="size-4" aria-hidden="true" />
            Sign In to Treasury
          </>
        )}
      </Button>
    </form>
  );
}
