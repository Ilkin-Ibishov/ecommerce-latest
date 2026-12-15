import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]

/**
 * Design D odometer number: each digit is a column that rolls to its value. With `rollIn` the digits
 * roll up from zero the first time the number shows (900 ms count-up, 60 ms per digit); afterwards, or
 * without it, a changed value rolls in 420 ms. Columns are keyed from the right so a longer number
 * keeps its units in place. Screen readers get `label` (or the text) once; the columns are decoration.
 * Only transform moves, and nothing moves under reduced motion.
 */
export function RollingNumber({
  text,
  label = text,
  rollIn = false,
  delayMs = 0,
  className,
}: {
  text: string
  label?: string
  rollIn?: boolean
  delayMs?: number
  className?: string
}) {
  const [shown, setShown] = useState(!rollIn)
  const [initialRoll, setInitialRoll] = useState(rollIn)
  const mountedText = useRef(text)

  useEffect(() => {
    if (shown) return
    let inner = 0
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setShown(true))
    })
    return () => {
      window.cancelAnimationFrame(outer)
      if (inner) window.cancelAnimationFrame(inner)
    }
  }, [shown])

  useEffect(() => {
    if (text !== mountedText.current && initialRoll) {
      setInitialRoll(false)
    }
  }, [text, initialRoll])

  const useRollInTiming = initialRoll && text === mountedText.current
  const chars = text.split("")
  return (
    <span className={cn("inline-flex tabular-nums", className)}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="inline-flex h-[1.2em] overflow-hidden leading-[1.2em]">
        {chars.map((ch, i) => {
          const key = chars.length - i
          if (!/[0-9]/.test(ch)) return <span key={key} className="whitespace-pre">{ch}</span>
          return (
            <span key={key} className="inline-block h-[1.2em] overflow-hidden">
              <span
                className={cn(
                  "flex flex-col transition-transform ease-d motion-reduce:transition-none",
                  useRollInTiming ? "duration-[900ms]" : "duration-[420ms]",
                )}
                style={{
                  transform: `translateY(${shown ? -1.2 * Number(ch) : 0}em)`,
                  transitionDelay: useRollInTiming ? `${delayMs + i * 60}ms` : undefined,
                }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="h-[1.2em]">{d}</span>
                ))}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}
