"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled route error:", error.digest ?? "no-digest");
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg items-center justify-center px-4 py-12">
      <Card className="w-full">
        <CardHeader>
          <div className="mb-2 inline-flex size-11 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertTriangle className="size-5" aria-hidden="true" />
          </div>
          <CardTitle className="text-xl">Something went wrong</CardTitle>
          <CardDescription>
            An unexpected error interrupted this request. No financial changes
            were committed partially.
          </CardDescription>
        </CardHeader>
        {error.digest && (
          <CardContent>
            <p className="rounded-md bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
              Reference ID: {error.digest}
            </p>
          </CardContent>
        )}
        <CardFooter className="flex flex-wrap gap-3">
          <Button onClick={reset} type="button">
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </Button>
          <Button variant="outline" asChild>
            <Link href="/">Return home</Link>
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
