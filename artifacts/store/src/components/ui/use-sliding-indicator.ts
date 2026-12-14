import { useLayoutEffect, useState, type RefObject } from "react"

export interface IndicatorRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Measures the `index`-th element that matches `selector` inside `containerRef` (which must be
 * positioned) and returns its box, so an absolutely positioned pill or underline can be moved
 * under it with a transform and slide between options with a CSS transition. Re-measures when
 * the container resizes. Returns null while nothing is selected or `active` is false.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  index: number,
  { selector = "[data-slide-item]", active = true }: { selector?: string; active?: boolean } = {},
): IndicatorRect | null {
  const [rect, setRect] = useState<IndicatorRect | null>(null)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!active || !container || index < 0) {
      setRect(null)
      return
    }
    const measure = () => {
      const item = container.querySelectorAll<HTMLElement>(selector)[index]
      if (!item) {
        setRect(null)
        return
      }
      const next = { x: item.offsetLeft, y: item.offsetTop, width: item.offsetWidth, height: item.offsetHeight }
      setRect((prev) =>
        prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height
          ? prev
          : next,
      )
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [containerRef, index, selector, active])

  return rect
}
