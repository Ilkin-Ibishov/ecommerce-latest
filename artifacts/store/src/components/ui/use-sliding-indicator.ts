import { useLayoutEffect, useState, type RefObject } from "react"

export interface IndicatorRect {
  x: number
  y: number
  width: number
  height: number
}

interface SlidingIndicatorOptions {
  /** Which children of the container are the options. */
  selector?: string
  /** false hides the indicator (e.g. the platform look of a shared part). */
  active?: boolean
  /** Scroll a sideways-scrolling container so the chosen option stays in view (never moves the page). */
  keepInView?: boolean
  /** Change it when the options change (e.g. their count) so the chosen one is measured again. */
  revision?: string | number
}

const sameRect = (a: IndicatorRect | null, b: IndicatorRect) =>
  !!a && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** Scrolls `box` sideways just enough to show `item`, with 16 px breathing room. */
function revealSideways(box: HTMLElement, item: HTMLElement) {
  const left = item.offsetLeft - 16
  const right = item.offsetLeft + item.offsetWidth + 16 - box.clientWidth
  if (left < box.scrollLeft) box.scrollLeft = Math.max(0, left)
  else if (right > box.scrollLeft) box.scrollLeft = right
}

/**
 * Design D sliding indicator: measures the `index`-th element matching `selector` inside
 * `containerRef` (which must be positioned) and returns its box, so `<SlidingIndicator>` can move a
 * pill or underline under it with a transform. Re-measures when the container or the item resizes.
 * Returns null while nothing is selected or `active` is false.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  index: number,
  { selector = "[data-slide-item]", active = true, keepInView = false, revision }: SlidingIndicatorOptions = {},
): IndicatorRect | null {
  const [rect, setRect] = useState<IndicatorRect | null>(null)

  useLayoutEffect(() => {
    const container = containerRef.current
    const item = active && index >= 0 ? container?.querySelectorAll<HTMLElement>(selector)[index] : undefined
    if (!container || !item) {
      setRect(null)
      return
    }
    const measure = () => {
      const next = { x: item.offsetLeft, y: item.offsetTop, width: item.offsetWidth, height: item.offsetHeight }
      setRect((prev) => (sameRect(prev, next) ? prev : next))
    }
    let rafId = requestAnimationFrame(() => {
      measure()
      if (keepInView) revealSideways(container, item)
    })
    if (typeof ResizeObserver === "undefined") return () => cancelAnimationFrame(rafId)
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(measure)
    })
    observer.observe(container)
    observer.observe(item)
    return () => {
      cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [containerRef, index, selector, active, keepInView, revision])

  return rect
}
