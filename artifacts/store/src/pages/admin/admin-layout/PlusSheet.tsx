import { Link } from "wouter";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { visibleQuickActions } from "./nav-actions";

/**
 * Phone "+" sheet ("What are we doing?"): the day's starting points as big tiles, the rest as
 * rows. Each one only opens an existing screen. The first tile is ink, the second the shop's
 * accent, the others grey, as on the board.
 */
export function PlusSheet({ open, onOpenChange, userRole }: { open: boolean; onOpenChange: (open: boolean) => void; userRole: string | null }) {
  const { t } = useI18n();
  const actions = visibleQuickActions(userRole);
  const big = actions.filter((a) => a.big);
  const rows = actions.filter((a) => !a.big);
  const tileTone = (i: number) =>
    i === 0 ? "bg-foreground text-background" : i === 1 ? "bg-primary text-primary-foreground" : "bg-secondary text-ink";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/45 animate-[d-fade_220ms_var(--d-ease)_both] motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="admin-sheet-up fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col gap-3.5 overflow-y-auto rounded-t-[22px] bg-card px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2.5 text-ink outline-none sm:left-1/2 sm:right-auto sm:w-[440px] sm:-translate-x-1/2"
        >
          <span aria-hidden="true" className="mx-auto block h-1 w-10 shrink-0 rounded-full bg-input" />
          <div className="flex items-center justify-between">
            <DialogPrimitive.Title className="text-xl font-bold tracking-[-0.01em]">{t("Admin.Shell.plusTitle")}</DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label={t("Admin.Common.close")}
              className="d-press -mr-2 flex size-11 items-center justify-center rounded-[10px] hover:bg-muted"
            >
              <X size={20} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {big.map((a, i) => {
              const Icon = a.icon;
              return (
                <div key={a.id} className="d-rise" style={{ "--i": i } as React.CSSProperties}>
                  <DialogPrimitive.Close asChild>
                    <Link
                      href={a.href}
                      className={cn(
                        "d-press flex h-full min-h-28 flex-col justify-between gap-2.5 rounded-2xl p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        tileTone(i),
                      )}
                    >
                      <Icon size={26} strokeWidth={1.8} aria-hidden="true" />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-base font-bold">{t(a.titleKey)}</span>
                        <span className="text-[13px] opacity-80">{t(a.subKey)}</span>
                      </span>
                    </Link>
                  </DialogPrimitive.Close>
                </div>
              );
            })}
          </div>
          {rows.length > 0 && (
            <ul className="flex flex-col">
              {rows.map((a) => {
                const Icon = a.icon;
                return (
                  <li key={a.id} className="border-b border-border last:border-b-0">
                    <DialogPrimitive.Close asChild>
                      <Link
                        href={a.href}
                        className="flex min-h-[52px] items-center gap-3.5 rounded-[10px] outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
                        <span className="flex-1 text-[15px] font-medium">{t(a.titleKey)}</span>
                        <span className="truncate text-[13px] text-muted-foreground">{t(a.subKey)}</span>
                        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                      </Link>
                    </DialogPrimitive.Close>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
