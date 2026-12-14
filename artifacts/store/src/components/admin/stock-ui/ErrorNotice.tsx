import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  children: ReactNode;
  /** "Retry" or "Close" button on the right. */
  action?: ReactNode;
  className?: string;
}

/** Red error line of design D: soft red field, ink-red text, one optional action. Announced at once. */
export function ErrorNotice({ children, action, className }: Props) {
  return (
    <div
      role="alert"
      className={cn(
        "d-fade flex items-start gap-3 rounded-[10px] bg-destructive/10 px-4 py-3 text-sm text-destructive",
        className,
      )}
    >
      <AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
