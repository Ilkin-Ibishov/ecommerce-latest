import { useRef, type KeyboardEvent, type ReactNode } from "react"
import { Link } from "wouter"

import { cn } from "@/lib/utils"
import { SlidingIndicator } from "@/components/ui/sliding-indicator"
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator"

export interface UnderlineTab {
  key: string
  label: ReactNode
  /** A choice kept in the URL renders as a link; otherwise the tab is a button. */
  href?: string
  onSelect?: () => void
  testId?: string
  disabled?: boolean
}

interface UnderlineTabsProps {
  items: ReadonlyArray<UnderlineTab>
  active: string
  ariaLabel: string
  /** Buttons that switch a view in place use the tab pattern (tablist, aria-selected, arrow keys). */
  asTabs?: boolean
  /** default: admin filter row (padded tabs, 14 px). spaced: storefront row (no padding, 24 px gaps, 15 px). */
  size?: "default" | "spaced"
  /** Omit the bottom 1 px rule when a parent bar already supplies a shared border. */
  borderless?: boolean
  className?: string
}

const SIZE = {
  default: { row: "", tab: "px-3.5 text-sm md:px-4" },
  spaced: { row: "gap-6", tab: "text-[15px]" },
} as const

const ARROWS: Record<string, (i: number, last: number) => number> = {
  ArrowRight: (i, last) => (i === last ? 0 : i + 1),
  ArrowLeft: (i, last) => (i === 0 ? last : i - 1),
  Home: () => 0,
  End: (_, last) => last,
}

/**
 * Design D tab row: the labels stay in place and a 2 px ink line slides under the chosen one, over a
 * 1 px rule. It scrolls sideways on a phone (bleeding to the screen edge in admin) and keeps the chosen
 * tab in view. Links say so with aria-current, toggle buttons with aria-pressed, tabs with aria-selected.
 */
export function UnderlineTabs({ items, active, ariaLabel, asTabs = false, size = "default", borderless = false, className }: UnderlineTabsProps) {
  const rowRef = useRef<HTMLDivElement>(null)
  const index = items.findIndex((item) => item.key === active)
  const rect = useSlidingIndicator(rowRef, index, { keepInView: true, revision: items.length })
  const Wrapper = asTabs ? "div" : "nav"

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = ARROWS[event.key]
    if (!step || items.length === 0) return
    event.preventDefault()
    let next = step(Math.max(index, 0), items.length - 1)
    if (event.key === "Home") {
      next = items.findIndex((item) => !item.disabled)
    } else if (event.key === "End") {
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (!items[i].disabled) {
          next = i
          break
        }
      }
    } else {
      for (let tries = 0; tries < items.length && items[next]?.disabled; tries += 1) {
        next = step(next, items.length - 1)
      }
    }
    if (next < 0 || items[next]?.disabled) return
    rowRef.current?.querySelectorAll<HTMLElement>("[data-slide-item]")[next]?.focus()
    items[next].onSelect?.()
  }

  return (
    <Wrapper aria-label={asTabs ? undefined : ariaLabel} className={cn("relative", size === "default" && "-mx-4 md:mx-0", className)}>
      <div
        ref={rowRef}
        role={asTabs ? "tablist" : undefined}
        aria-label={asTabs ? ariaLabel : undefined}
        className={cn(
          "relative flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          size === "default" && "px-4 md:px-0",
          SIZE[size].row,
        )}
      >
        {!borderless && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-border" />}
        {items.map((item, i) => {
          const selected = i === index
          const cls = cn(
            "relative inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap transition-colors duration-[120ms] motion-reduce:transition-none md:min-h-10",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            "disabled:pointer-events-none disabled:opacity-50",
            SIZE[size].tab,
            selected ? "font-semibold text-ink" : "text-muted-foreground hover:text-ink",
          )
          return item.href !== undefined ? (
            <Link key={item.key} href={item.href} data-slide-item="" aria-current={selected ? "page" : undefined} data-testid={item.testId} className={cls}>
              {item.label}
            </Link>
          ) : (
            <button
              key={item.key}
              type="button"
              data-slide-item=""
              role={asTabs ? "tab" : undefined}
              aria-selected={asTabs ? selected : undefined}
              aria-pressed={asTabs ? undefined : selected}
              tabIndex={asTabs ? (i === Math.max(index, 0) ? 0 : -1) : undefined}
              data-testid={item.testId}
              disabled={item.disabled}
              onClick={item.onSelect}
              onKeyDown={asTabs ? onKeyDown : undefined}
              className={cls}
            >
              {item.label}
            </button>
          )
        })}
        <SlidingIndicator rect={rect} />
      </div>
    </Wrapper>
  )
}
