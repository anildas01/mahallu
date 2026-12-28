import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await requireSession().catch(() => null);
  if (session?.ok) {
    redirect("/dashboard");
  }
  redirect("/login");
}
