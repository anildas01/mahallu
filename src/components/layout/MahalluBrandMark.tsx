import { cn } from "@/lib/utils";

interface MahalluBrandMarkProps {
  className?: string;
  inverted?: boolean;
}

/**
 * Bespoke Mahallu Fund architectural arch & ledger crest mark.
 */
export function MahalluBrandMark({
  className,
  inverted = false,
}: MahalluBrandMarkProps) {
  return (
    <span
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-xl shadow-xs",
        inverted
          ? "border border-white/20 bg-white/12 text-white backdrop-blur-xs"
          : "bg-primary text-primary-foreground",
        className,
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="size-5"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M12 3.25C10.2 5.4 6.5 7.2 6.5 11.4V18.75C6.5 19.44 7.06 20 7.75 20H16.25C16.94 20 17.5 19.44 17.5 18.75V11.4C17.5 7.2 13.8 5.4 12 3.25Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 13.25H14.5M9.5 16.25H13"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <circle cx="12" cy="9.4" r="1.1" fill="currentColor" />
      </svg>
    </span>
  );
}
