import { Bell, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MobileNav } from "./MobileNav";

export function Header() {
    return (
        <header className="h-16 border-b px-6 flex items-center justify-between bg-background sticky top-0 z-10">
            <div className="flex items-center gap-4 w-full max-w-sm">
                <MobileNav />
                <div className="relative w-full">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        type="search"
                        placeholder="Search..."
                        className="pl-9 w-full bg-muted/50 border-none focus-visible:ring-1"
                    />
                </div>
            </div>

            <div className="flex items-center gap-4">
                <button className="p-2 text-muted-foreground hover:text-foreground rounded-full hover:bg-muted transition-colors relative">
                    <Bell className="h-5 w-5" />
                    <span className="absolute top-2 right-2 h-2 w-2 bg-red-500 rounded-full border-2 border-background"></span>
                </button>
                <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary">
                    AD
                </div>
            </div>
        </header>
    );
}
