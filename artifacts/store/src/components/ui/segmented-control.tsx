import * as React from "react"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator"

/**
 * Pick one of a few options shown side by side, such as the till's payment method. The look is the
 * till's tender selector today (selected: "border-primary bg-primary/10 font-semibold").
 *
 * It follows the ARIA radio group pattern: Tab enters at the selected option (or the first enabled one),
 * arrow keys move and select, Home and End jump, and disabled options are skipped.
 */
export interface SegmentedOption<T extends string> {
  value: T
  label: React.ReactNode
  disabled?: boolean
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  /** null when nothing is chosen yet. T is read from `options` only (NoInfer), so literal values type-check. */
  value: NoInfer<T> | null
  onValueChange: (value: NoInfer<T>) => void
  /** Names the group for screen readers, e.g. t("Admin.Counter.paymentMethod"). */
  "aria-label": string
  disabled?: boolean
  size?: "default" | "touch"
  /** Grid columns; defaults to one column per option. */
  columns?: number
  className?: string
}

export function SegmentedControl<const T extends string>({
  options,
  value,
  onValueChange,
  disabled = false,
  size = "default",
  columns,
  className,
  ...aria
}: SegmentedControlProps<T>) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])
  const d = useThemeD()
  const enabled = options.map((o) => !disabled && !o.disabled)
  const selectedIndex = options.findIndex((o) => o.value === value)
  const tabStop = selectedIndex >= 0 && enabled[selectedIndex] ? selectedIndex : enabled.indexOf(true)

  const move = (from: number, step: 1 | -1) => {
    for (let i = 1; i <= options.length; i++) {
      const next = (from + step * i + options.length) % options.length
      if (enabled[next]) return next
    }
    return -1
  }

  const choose = (index: number) => {
    if (index < 0 || !enabled[index]) return
    refs.current[index]?.focus()
    if (options[index].value !== value) onValueChange(options[index].value)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys: Record<string, () => number> = {
      ArrowRight: () => move(index, 1),
      ArrowDown: () => move(index, 1),
      ArrowLeft: () => move(index, -1),
      ArrowUp: () => move(index, -1),
      Home: () => enabled.indexOf(true),
      End: () => enabled.lastIndexOf(true),
    }
    const target = keys[event.key]
    if (!target) return
    event.preventDefault()
    choose(target())
  }

  // Design D: one white pill slides under the chosen option; the labels stay where they are.
  const groupRef = React.useRef<HTMLDivElement>(null)
  const indicator = useSlidingIndicator(groupRef, selectedIndex, { selector: '[role="radio"]', active: d })

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={aria["aria-label"]}
      aria-disabled={disabled || undefined}
      className={cn(d ? "relative grid gap-1 rounded-xl bg-secondary p-1" : "grid gap-2", className)}
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {d && indicator && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 rounded-[9px] bg-background shadow-[0_1px_3px_hsl(var(--foreground)/0.12)] motion-safe:transition-[transform,width,height] motion-safe:duration-[260ms] motion-safe:ease-d"
          style={{
            transform: `translate(${indicator.x}px, ${indicator.y}px)`,
            width: indicator.width,
            height: indicator.height,
          }}
        />
      )}
      {options.map((option, index) => {
        const selected = index === selectedIndex
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!enabled[index]}
            tabIndex={index === tabStop ? 0 : -1}
            onClick={() => choose(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              d
                ? "relative z-[1] rounded-[9px] text-sm text-foreground transition-colors hover:text-foreground"
                : "rounded-lg border text-sm transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "disabled:cursor-not-allowed disabled:opacity-50",
              size === "touch" ? "min-h-12 px-3 py-2 text-base" : d ? "min-h-10 px-3 py-2" : "px-2 py-2",
              d
                ? selected ? "font-semibold" : "text-muted-foreground"
                : selected ? "border-primary bg-primary/10 font-semibold" : "border-border",
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
