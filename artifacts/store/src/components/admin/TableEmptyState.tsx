import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface TableEmptyStateProps {
  message: ReactNode;
  colSpan: number;
  /** Optional bold first line ("No orders yet"); `message` then reads as the explanation. */
  title?: ReactNode;
  /** Optional line icon shown in a soft grey circle above the text. */
  icon?: LucideIcon;
  /** Optional next step, e.g. a link or button ("Add a product"). */
  action?: ReactNode;
}

/**
 * A single full-width table row for an empty / no-results state (design D, AdminStates board):
 * centred, calm grey text, with an optional icon, title and next step.
 */
export function TableEmptyState({ message, colSpan, title, icon: Icon, action }: TableEmptyStateProps) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-14 text-center">
        <div className="d-fade mx-auto flex max-w-sm flex-col items-center gap-2">
          {Icon && (
            <span aria-hidden="true" className="mb-1 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon size={22} strokeWidth={1.8} />
            </span>
          )}
          {title && <p className="text-[17px] font-semibold text-ink">{title}</p>}
          <div className="text-sm leading-relaxed text-muted-foreground">{message}</div>
          {action && <div className="mt-2">{action}</div>}
        </div>
      </td>
    </tr>
  );
}
