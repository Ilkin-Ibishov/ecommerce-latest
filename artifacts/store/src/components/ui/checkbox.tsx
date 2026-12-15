import * as React from "react"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"

/**
 * A native checkbox with its label, in the current look ("w-4 h-4" box, "flex items-center gap-2 text-sm"
 * label). Native means the indeterminate state, keyboard and form submit all work without extra code.
 */
export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: React.ReactNode
  /** Shows the "some selected" dash, for a select-all box over a list. */
  indeterminate?: boolean
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, indeterminate = false, className, disabled, onChange, ...props }, ref) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null)
    const d = useThemeD()
    React.useImperativeHandle(ref, () => innerRef.current as HTMLInputElement)
    React.useEffect(() => {
      if (innerRef.current) innerRef.current.indeterminate = indeterminate
    }, [indeterminate])

    return (
      <label
        className={cn(
          d ? "inline-flex min-h-11 md:min-h-6 items-center gap-2.5 text-sm" : "inline-flex items-center gap-2 text-sm",
          disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
          className,
        )}
      >
        <input
          ref={innerRef}
          type="checkbox"
          disabled={disabled}
          {...props}
          onChange={(event) => {
            onChange?.(event)
            // A click clears the browser's indeterminate flag; put it back while the prop still asks for it.
            // If the parent changes the prop, the effect above sets the new value on the next render.
            event.currentTarget.indeterminate = indeterminate
          }}
          className={
            d
              ? "h-[18px] w-[18px] shrink-0 cursor-[inherit] accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              : "h-4 w-4 cursor-[inherit] rounded border-border"
          }
        />
        <span>{label}</span>
      </label>
    )
  },
)
Checkbox.displayName = "Checkbox"
