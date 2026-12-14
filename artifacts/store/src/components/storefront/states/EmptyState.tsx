import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: LucideIcon;
  /** Large faded text in place of the icon, for example "404". */
  mark?: string;
  title: ReactNode;
  message?: ReactNode;
  /** Buttons or links under the message. */
  children?: ReactNode;
  /** Render the title as the page heading (h1) or a section heading (h2). */
  as?: "h1" | "h2";
  /** "page" centres the block on a page; "panel" sits inside a sheet or card. */
  variant?: "page" | "panel";
  className?: string;
  role?: "status" | "alert";
}

/**
 * Design D empty, error and not-found block: one quiet icon, a plain headline, one line of help and the
 * next step. It rises in once (400 ms); with reduced motion it simply appears.
 */
export function EmptyState({
  icon: Icon, mark, title, message, children, as: Heading = "h2", variant = "page", className, role,
}: EmptyStateProps) {
  return (
    <div
      role={role}
      className={cn(
        "d-rise mx-auto flex w-full max-w-md flex-col items-center gap-4 text-center",
        variant === "page" ? "px-4 py-16 sm:py-24" : "px-2 py-10",
        className,
      )}
    >
      {mark ? (
        <span className="text-5xl font-bold tracking-tight text-input" aria-hidden="true">{mark}</span>
      ) : Icon ? (
        <span className="flex size-16 items-center justify-center rounded-full bg-muted text-subtle" aria-hidden="true">
          <Icon size={28} strokeWidth={1.5} />
        </span>
      ) : null}
      <div className="flex flex-col gap-2">
        <Heading className="text-xl font-bold tracking-tight text-ink sm:text-[22px]">{title}</Heading>
        {message && <p className="text-[15px] leading-relaxed text-muted-foreground">{message}</p>}
      </div>
      {children && <div className="flex w-full flex-col items-center gap-3 pt-1 sm:w-auto sm:flex-row sm:justify-center">{children}</div>}
    </div>
  );
}

/** Shared class for the main action in an empty or error state (accent fill). */
export const stateActionPrimary =
  "d-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-6 text-[15px] font-semibold " +
  "text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
  "focus-visible:ring-offset-2 sm:w-auto";

/** Shared class for the second action in an empty or error state (outline). */
export const stateActionSecondary =
  "d-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-input bg-background px-6 " +
  "text-[15px] font-semibold text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto";
