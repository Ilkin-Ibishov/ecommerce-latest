import { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Check, ChevronDown, Globe } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { cn } from "@/lib/utils";

const LOCALES = ["az", "ru", "en"] as const;

/**
 * AZ / RU / EN switch. `compact` is a quiet dropdown button in the desktop header so the cart stays
 * the rightmost anchor; `pills` is the larger row at the bottom of the phone menu drawer.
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
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const switchLocale = (newLocale: string) => {
    setOpen(false);
    const parts = location.split("/").filter(Boolean);
    if ((LOCALES as readonly string[]).includes(parts[0])) parts[0] = newLocale;
    else parts.unshift(newLocale);
    const search = window.location.search || "";
    window.location.href = `/${parts.join("/")}${search}${window.location.hash || ""}`;
  };

  if (variant === "pills") {
    return (
      <div className={cn("flex items-center gap-1.5", className)}>
        {LOCALES.map((l) => {
          const current = currentLocale === l;
          return (
            <button
              key={l}
              type="button"
              onClick={() => switchLocale(l)}
              aria-label={fill(t("StoreChrome.drawer.switchToLang"), { lang: l.toUpperCase() })}
              aria-current={current ? "true" : undefined}
              className={cn(
                "d-press inline-flex h-10 min-w-11 items-center justify-center rounded-[10px] px-3 text-[13px] font-semibold",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                current ? "bg-primary text-primary-foreground" : "border border-input text-foreground hover:bg-muted",
              )}
            >
              {l.toUpperCase()}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`${currentLocale.toUpperCase()} — ${t("StoreChrome.drawer.language")}`}
        aria-expanded={open}
        aria-controls={menuId}
        className={cn(
          "d-press inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-foreground",
          "transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          open && "bg-muted",
        )}
      >
        <Globe size={16} strokeWidth={1.7} aria-hidden="true" className="text-muted-foreground" />
        <span>{currentLocale.toUpperCase()}</span>
        <ChevronDown
          size={14}
          strokeWidth={1.8}
          aria-hidden="true"
          className={cn("text-muted-foreground transition-transform duration-200 ease-d", open && "rotate-180")}
        />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            id={menuId}
            className={cn(
              "absolute right-0 top-full z-50 mt-2 w-28 origin-top-right rounded-xl border border-border bg-popover p-1 shadow-lg",
              "motion-safe:animate-[d-menu-in_160ms_var(--d-ease)_both]",
            )}
          >
            {LOCALES.map((l) => {
              const current = currentLocale === l;
              return (
                <button
                  key={l}
                  type="button"
                  onClick={() => switchLocale(l)}
                  aria-label={fill(t("StoreChrome.drawer.switchToLang"), { lang: l.toUpperCase() })}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-[13px] font-semibold transition-colors",
                    "hover:bg-muted focus-visible:bg-muted focus-visible:outline-none",
                    current ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span>{l.toUpperCase()}</span>
                  {current && <Check size={14} strokeWidth={2} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
