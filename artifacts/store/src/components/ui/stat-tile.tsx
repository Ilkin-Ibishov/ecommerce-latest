import type { CSSProperties, ReactNode } from "react"

import { cn } from "@/lib/utils"

const VALUE_SIZE = {
  sm: "text-base",
  md: "text-xl md:text-2xl",
  lg: "text-[26px] leading-tight md:text-[28px]",
  xl: "text-[28px] leading-tight md:text-[32px]",
} as const

export interface StatTileProps {
  label: ReactNode
  /** The figure; pass <Money> or <RollingNumber> for amounts and count-ups. */
  value: ReactNode
  /** One grey line under the figure. */
  hint?: ReactNode
  /** Extra lines between the figure and the hint (e.g. the change against the period before). */
  children?: ReactNode
  /** md for a row of tiles, xl for the one number that matters most on a screen. */
  size?: keyof typeof VALUE_SIZE
  /** muted: grey 16 px tile. plain: no surface, for tiles on hairlines (the caller pads them). */
  surface?: "muted" | "plain"
  /** Colour class of the figure when it carries a state (e.g. text-destructive); ink otherwise. */
  tone?: string
  /** Inside a <dl>: label becomes <dt>, figure and hint <dd>. */
  inList?: boolean
  /** Position in a row of tiles, for the 40 ms appear stagger. */
  index?: number
  className?: string
  "data-testid"?: string
  /** span: the tile sits inside a button (a button holds only inline content). */
  as?: "div" | "span"
}

/** The one design D number tile: small grey label, the figure in ink with tabular digits, a grey hint. */
export function StatTile({
  label, value, hint, children, size = "md", surface = "muted", tone, inList = false, index = 0, className, as: Box = "div", ...rest
}: StatTileProps) {
  const Label = inList ? "dt" : "span"
  const Value = inList ? "dd" : "span"
  return (
    <Box
      data-testid={rest["data-testid"]}
      className={cn(
        "flex min-w-0 flex-col gap-1",
        surface === "muted" ? "d-rise rounded-2xl bg-muted p-4 md:p-5" : "py-4",
        className,
      )}
      style={surface === "muted" ? ({ "--i": index } as CSSProperties) : undefined}
    >
      <Label className="truncate text-[13px] text-muted-foreground">{label}</Label>
      <Value className={cn("tabular font-semibold tracking-[-0.02em]", tone ?? "text-ink", VALUE_SIZE[size])}>{value}</Value>
      {children}
      {hint && <Value className="text-[13px] text-muted-foreground">{hint}</Value>}
    </Box>
  )
}
