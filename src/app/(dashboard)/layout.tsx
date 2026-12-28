import { redirect } from "next/navigation";
import { DashboardShellHeader } from "@/components/layout/DashboardShellHeader";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { requireSession } from "@/lib/session";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const authResult = await requireSession();
  if (!authResult.ok) {
    redirect("/login");
  }

  const { actor } = authResult;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <DashboardShellHeader
        actor={{
          name: actor.name,
          role: actor.role,
          collectorCode: actor.collectorCode,
        }}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-24 sm:px-6 md:py-6 md:pb-8">
        {children}
      </main>

      <MobileBottomNav role={actor.role} />
    </div>
  );
}
