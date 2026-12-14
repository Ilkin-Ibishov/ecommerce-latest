import { useLocation } from "wouter";
import { cn } from "@/lib/utils";

/**
 * AZ / RU / EN switch. `compact` sits in the desktop header (quiet text buttons, the current one
 * on a muted chip); `pills` is the larger row at the bottom of the phone menu drawer, where the
 * current language is filled with the shop accent.
 */
export function LocaleSwitcher({
  currentLocale,
  variant = "compact",
  className,
}: {
  currentLocale: string;
  variant?: "compact" | "pills";
  className?: string;
}) {
  const [location] = useLocation();
  const locales = ["az", "ru", "en"];

  const switchLocale = (newLocale: string) => {
    const parts = location.split("/").filter(Boolean);
    if (locales.includes(parts[0])) parts[0] = newLocale;
    else parts.unshift(newLocale);
    const search = window.location.search || "";
    window.location.href = `/${parts.join("/")}${search}${window.location.hash || ""}`;
  };

  return (
    <div className={cn("flex items-center", variant === "pills" ? "gap-1.5" : "gap-0.5", className)}>
      {locales.map((l) => {
        const current = currentLocale === l;
        return (
          <button
            key={l}
            type="button"
            onClick={() => switchLocale(l)}
            aria-label={`Switch to ${l.toUpperCase()}`}
            aria-current={current ? "true" : undefined}
            className={cn(
              "d-press inline-flex items-center justify-center text-[13px] font-semibold",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              variant === "pills"
                ? cn(
                    "h-10 min-w-11 rounded-[10px] px-3",
                    current ? "bg-primary text-primary-foreground" : "border border-input text-foreground hover:bg-muted",
                  )
                : cn(
                    "h-9 min-w-9 rounded-lg px-2",
                    current ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  ),
            )}
          >
            {l.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
