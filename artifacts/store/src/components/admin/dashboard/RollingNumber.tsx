import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * A number that rolls into place like an odometer the first time it shows (design D, "count-up").
 * Screen readers and tests get the full text once, in a hidden span; the rolling digits are
 * decoration. Only transform moves, and nothing moves when the user asks for reduced motion.
 */
export function RollingNumber({ text, className, delayMs = 0 }: { text: string; className?: string; delayMs?: number }) {
  const [rolled, setRolled] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setRolled(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  return (
    <span className={cn("inline-flex tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex h-[1.2em] overflow-hidden leading-[1.2em]">
        {text.split("").map((ch, i) =>
          /[0-9]/.test(ch) ? (
            <span key={i} className="inline-block h-[1.2em] overflow-hidden">
              <span
                className="flex flex-col transition-transform duration-[900ms] ease-d motion-reduce:transition-none"
                style={{
                  transform: `translateY(${rolled ? -1.2 * Number(ch) : 0}em)`,
                  transitionDelay: `${delayMs + i * 60}ms`,
                }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="h-[1.2em]">{d}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={i} className="whitespace-pre">{ch}</span>
          ),
        )}
      </span>
    </span>
  );
}
