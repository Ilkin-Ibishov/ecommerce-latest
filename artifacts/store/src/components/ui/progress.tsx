import { useEffect, useState, type CSSProperties } from "react"

import { cn } from "@/lib/utils"
import { TONE_FILL, type Tone } from "@/lib/design/tones"

const HEIGHT = { xs: "h-0.5", thin: "h-1", sm: "h-1.5", md: "h-2" } as const

export interface ProgressProps {
  value: number
  max?: number
  /** Names the bar for screen readers; leave it out only with `decorative`. */
  label?: string
  /** accent: progress the user makes (shop colour). A tone: limits and states (danger, warning, ink…). */
  tone?: "accent" | Tone
  size?: keyof typeof HEIGHT
  /** Grey of the empty track: secondary (panels on white) or border (on a grey surface). */
  track?: "secondary" | "border"
  /** Grows from empty the first time it shows, after `delayMs` (staggered bars). */
  growIn?: boolean
  delayMs?: number
  /** A soft overshoot, for a bar the shopper fills (free delivery). */
  spring?: boolean
  /** Hidden from screen readers when the same fact is already in the text next to it. */
  decorative?: boolean
  className?: string
  /** Overrides the fill colour (e.g. a lighter second bar in a breakdown). */
  fillClassName?: string
}

/**
 * The one design D progress bar: a rounded track and a fill that grows with a transform (scaleX, never
 * width), 500 ms with the D easing, still under reduced motion.
 */
export function Progress({
  value, max = 100, label, tone = "accent", size = "md", track = "secondary", growIn = false, delayMs = 0,
  spring = false, decorative = false, className, fillClassName,
}: ProgressProps) {
  const [shown, setShown] = useState(!growIn)
  useEffect(() => {
    if (shown) return
    const id = window.requestAnimationFrame(() => setShown(true))
    return () => window.cancelAnimationFrame(id)
  }, [shown])

  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  const a11y = decorative
    ? { "aria-hidden": true as const }
    : { role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": Math.round(max), "aria-valuenow": Math.round(Math.min(value, max)) }

  return (
    <div {...a11y} className={cn("w-full overflow-hidden rounded-full", HEIGHT[size], track === "border" ? "bg-border" : "bg-secondary", className)}>
      <div
        className={cn(
          "h-full w-full origin-left rounded-full transition-[transform,background-color] motion-reduce:transition-none",
          spring ? "duration-[600ms] ease-[cubic-bezier(.34,1.56,.64,1)]" : "duration-500 ease-d",
          tone === "accent" ? "bg-primary" : TONE_FILL[tone],
          fillClassName,
        )}
        style={{ transform: `scaleX(${shown ? ratio : 0})`, transitionDelay: delayMs ? `${delayMs}ms` : undefined } as CSSProperties}
      />
    </div>
  )
}
