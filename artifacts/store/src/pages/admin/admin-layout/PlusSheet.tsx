import type { AdminAccess } from "@/lib/admin-access";
import { Link } from "wouter";
import { SheetClose } from "@/components/ui/sheet";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { visibleQuickActions } from "./nav-actions";

/**
 * Phone "+" sheet ("What are we doing?"): the day's starting points as big tiles, the rest as
 * rows. Each one only opens an existing screen. The first tile is ink, the second the shop's
 * accent, the others grey, as on the board.
 */
export function PlusSheet({ open, onOpenChange, access }: { open: boolean; onOpenChange: (open: boolean) => void; access: AdminAccess }) {
  const { t } = useI18n();
  const actions = visibleQuickActions(access);
  const big = actions.filter((a) => a.big);
  const rows = actions.filter((a) => !a.big);
  const tileTone = (i: number) =>
    i === 0 ? "bg-foreground text-background" : i === 1 ? "bg-primary text-primary-foreground" : "bg-secondary text-ink";

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("Admin.Shell.plusTitle")}
      className="bg-card text-ink"
      bodyClassName="flex flex-col gap-3.5"
    >
      <div className="grid grid-cols-2 gap-2.5">
        {big.map((a, i) => {
          const Icon = a.icon;
          return (
            <div key={a.id} className="d-rise" style={{ "--i": i } as React.CSSProperties}>
              <SheetClose asChild>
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
              </SheetClose>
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
                <SheetClose asChild>
                  <Link
                    href={a.href}
                    className="flex min-h-[52px] items-center gap-3.5 rounded-[10px] outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
                    <span className="flex-1 text-[15px] font-medium">{t(a.titleKey)}</span>
                    <span className="truncate text-[13px] text-muted-foreground">{t(a.subKey)}</span>
                    <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                  </Link>
                </SheetClose>
              </li>
            );
          })}
        </ul>
      )}
    </BottomSheet>
  );
}
