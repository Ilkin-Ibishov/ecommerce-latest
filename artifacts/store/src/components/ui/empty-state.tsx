import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * page: centred block that fills a page (not found, empty cart, order error).
 * panel: the same block inside a sheet or card.
 * muted: quiet grey panel in a listing ("nothing matches").
 * compact: small block inside a table row (admin lists).
 */
export type EmptyStateVariant = "page" | "panel" | "muted" | "compact"

const VARIANT: Record<EmptyStateVariant, { box: string; icon: string; iconSize: number; title: string; message: string; actions: string }> = {
  page: {
    box: "d-rise mx-auto w-full max-w-md gap-4 px-4 py-16 sm:py-24",
    icon: "size-16 text-subtle",
    iconSize: 28,
    title: "text-xl font-bold tracking-tight sm:text-[22px]",
    message: "text-[15px] leading-relaxed",
    actions: "w-full flex-col gap-3 pt-1 sm:w-auto sm:flex-row",
  },
  panel: {
    box: "d-rise mx-auto w-full max-w-md gap-4 px-2 py-10",
    icon: "size-16 text-subtle",
    iconSize: 28,
    title: "text-xl font-bold tracking-tight sm:text-[22px]",
    message: "text-[15px] leading-relaxed",
    actions: "w-full flex-col gap-3 pt-1 sm:w-auto sm:flex-row",
  },
  muted: {
    box: "d-fade gap-2 rounded-2xl bg-muted px-6 py-10 md:px-10 md:py-12",
    icon: "size-12 bg-background text-muted-foreground",
    iconSize: 22,
    title: "text-lg font-semibold tracking-[-0.01em] md:text-[22px]",
    message: "max-w-[560px] text-[15px] leading-relaxed",
    actions: "mt-3 flex-wrap gap-2",
  },
  compact: {
    box: "d-fade mx-auto max-w-sm gap-2",
    icon: "mb-1 size-12 text-muted-foreground",
    iconSize: 22,
    title: "text-[17px] font-semibold",
    message: "text-sm leading-relaxed",
    actions: "mt-2",
  },
}

export interface EmptyStateProps {
  title?: ReactNode
  /** One line of help under the title. */
  message?: ReactNode
  /** A quiet line icon in a soft circle above the title. */
  icon?: LucideIcon
  /** Large faded text in place of the icon, for example "404". */
  mark?: string
  /** Buttons or links under the message (the next step). */
  children?: ReactNode
  /** The title's element: h1 when the block is the whole page, p inside a table. */
  as?: "h1" | "h2" | "p"
  variant?: EmptyStateVariant
  align?: "center" | "start"
  role?: "status" | "alert"
  className?: string
}

/**
 * The one design D empty, error and not-found block: one quiet icon, a plain headline, one line of help
 * and the next step. It appears once (rise or fade); with reduced motion it simply appears.
 */
export function EmptyState({
  title, message, icon: Icon, mark, children, as: Title = "h2", variant = "page", align = "center", role, className,
}: EmptyStateProps) {
  const v = VARIANT[variant]
  const Message = variant === "compact" ? "div" : "p"
  const center = align === "center"
  return (
    <div role={role} className={cn("flex flex-col", center ? "items-center text-center" : "items-start text-left", v.box, className)}>
      {mark ? (
        <span className="text-5xl font-bold tracking-tight text-input" aria-hidden="true">{mark}</span>
      ) : Icon ? (
        <span className={cn("flex items-center justify-center rounded-full bg-muted", v.icon)} aria-hidden="true">
          <Icon size={v.iconSize} strokeWidth={1.6} />
        </span>
      ) : null}
      {(title || message) && (
        <div className={cn("flex flex-col gap-2", center && "items-center")}>
          {title && <Title className={cn("text-ink", v.title)}>{title}</Title>}
          {message && <Message className={cn("text-muted-foreground", v.message)}>{message}</Message>}
        </div>
      )}
      {children && <div className={cn("flex", center && "items-center justify-center", v.actions)}>{children}</div>}
    </div>
  )
}
