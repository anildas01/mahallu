import { redirect } from "next/navigation";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { AppTopbar } from "@/components/layout/AppTopbar";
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

  const actor = {
    name: authResult.actor.name,
    role: authResult.actor.role,
    collectorCode: authResult.actor.collectorCode,
  };

  return (
    <div className="flex min-h-dvh bg-background">
      <AppSidebar actor={actor} />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopbar actor={actor} />

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-5 pb-24 sm:px-6 md:py-7 md:pb-10 lg:px-8">
          {children}
        </main>
      </div>

      <MobileBottomNav role={actor.role} />
    </div>
  );
}
