import Link from "next/link";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg items-center justify-center px-4 py-12">
      <Card className="w-full">
        <CardHeader>
          <div className="mb-2 inline-flex size-11 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
            <FileQuestion className="size-5" aria-hidden="true" />
          </div>
          <CardTitle className="text-xl">Page not found</CardTitle>
          <CardDescription>
            The requested Mahallu Fund ledger or committee page does not exist
            or has moved.
          </CardDescription>
        </CardHeader>
        <CardFooter className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to home
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/login">Committee sign in</Link>
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
