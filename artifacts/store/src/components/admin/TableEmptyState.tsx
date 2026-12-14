import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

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

/** A single full-width table row holding the compact design D empty / no-results state. */
export function TableEmptyState({ message, colSpan, title, icon, action }: TableEmptyStateProps) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-14 text-center">
        <EmptyState variant="compact" as="p" title={title} message={message} icon={icon}>
          {action}
        </EmptyState>
      </td>
    </tr>
  );
}
