import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { BottomSheet } from "@/components/ui/bottom-sheet";

/** One labelled step in a row's "⋯" sheet. `danger` steps (delete) come last and are red. */
export interface RowAction {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * #943 A1: a row's rarer steps (edit, turn off, delete) behind one 44 px "⋯" button, as labelled
 * lines in a bottom sheet, so a phone row shows no bare icons and delete is never one slip away.
 */
export function RowActionsSheet({ title, actions, className }: {
  title: string;
  actions: RowAction[];
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (actions.length === 0) return null;
  const ordered = [...actions.filter((a) => !a.danger), ...actions.filter((a) => a.danger)];
  return (
    <>
      <button
        type="button"
        aria-label={`${t("Admin.Common.moreActions")}: ${title}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(
          "d-press inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        <MoreHorizontal size={20} aria-hidden="true" />
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title={title}>
        <ul className="divide-y divide-border pb-4">
          {ordered.map((a, i) => (
            <li key={`${i}-${a.label}`}>
              <button
                type="button"
                disabled={a.disabled}
                onClick={() => { setOpen(false); a.onSelect(); }}
                className={cn(
                  "flex min-h-12 w-full items-center text-left text-[15px] font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  a.danger ? "text-destructive-text" : "text-ink",
                )}
              >
                {a.label}
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  );
}
