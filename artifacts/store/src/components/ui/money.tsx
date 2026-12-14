import * as React from "react"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"
import { formatAzn, toAmount } from "@/lib/format-money"

/**
 * An amount of money: "12.50 AZN" in tabular figures, so columns of amounts line up.
 * `signed` adds "+" to positive amounts (differences, corrections). `tone="auto"` colours a gain green
 * and a loss red, for difference columns; the default keeps the ink colour, because text is ink
 * (docs/rules/09-design.md). A missing amount shows "—", never "NaN AZN".
 */
export interface MoneyProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  value: number | string | null | undefined
  signed?: boolean
  tone?: "ink" | "auto"
}

export function Money({ value, signed = false, tone = "ink", className, ...props }: MoneyProps) {
  const d = useThemeD()
  const amount = toAmount(value)
  let text = formatAzn(amount)
  // A positive amount that rounds to 0.00 is zero, so it gets no "+".
  const nonZero = amount !== null && text !== "0.00 AZN"
  if (signed && nonZero && amount > 0) text = `+${text}`
  const toneClass =
    tone === "auto" && nonZero
      ? amount > 0
        ? d ? "text-success" : "text-green-700 dark:text-green-400"
        : "text-destructive"
      : undefined
  return (
    <span {...props} className={cn("tabular whitespace-nowrap", toneClass, className)}>
      {text}
    </span>
  )
}
