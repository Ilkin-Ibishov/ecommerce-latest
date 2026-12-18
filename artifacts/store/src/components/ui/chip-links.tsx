import { useEffect, useRef, type ReactNode } from "react"
import { Link } from "wouter"

import { cn } from "@/lib/utils"

export interface ChipItem {
  key: string
  label: ReactNode
  /** A choice kept in the URL renders as a link; otherwise the chip is a button. */
  href?: string
  onSelect?: () => void
  testId?: string
}

interface ChipLinksProps {
  items: ReadonlyArray<ChipItem>
  active: string
  ariaLabel: string
  className?: string
}

/** A row of pill chips that scrolls sideways (44 px tall); the active chip is scrolled into view on load. */
export function ChipLinks({ items, active, ariaLabel, className }: ChipLinksProps) {
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    rowRef.current?.querySelector("[data-active]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" })
  }, [active])

  return (
    <nav aria-label={ariaLabel} className={cn("-mx-4 md:mx-0", className)}>
      <div ref={rowRef} className="flex gap-2 overflow-x-auto px-4 md:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => {
          const selected = item.key === active
          const cls = cn(
            "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm transition-colors duration-[120ms] motion-reduce:transition-none",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            selected ? "border-ink bg-ink font-semibold text-white" : "border-border bg-card text-muted-foreground hover:text-ink",
          )
          const mark = selected ? { "data-active": "" } : {}
          return item.href !== undefined ? (
            <Link key={item.key} href={item.href} aria-current={selected ? "page" : undefined} data-testid={item.testId} className={cls} {...mark}>
              {item.label}
            </Link>
          ) : (
            <button key={item.key} type="button" aria-pressed={selected} data-testid={item.testId} onClick={item.onSelect} className={cls} {...mark}>
              {item.label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
