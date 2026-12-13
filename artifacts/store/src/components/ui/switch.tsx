import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * An on/off switch in the look the page editor's ToggleSwitch has today (green when on).
 * It is a `<button role="switch">`, because `<input type="checkbox" switch>` works only in Safari
 * (modern-web-guidance "switch", 2026-12). Space and Enter toggle it as on any button.
 */
export interface SwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "value" | "children"> {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** Visible label. Without one, pass aria-label or aria-labelledby. */
  label?: React.ReactNode
}

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onCheckedChange, label, disabled, className, onClick, id, ...props }, ref) => {
    const autoId = React.useId()
    const buttonId = id ?? `switch-${autoId}`
    const labelId = label ? `${buttonId}-label` : undefined

    const button = (
      <button
        ref={ref}
        id={buttonId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        {...props}
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) onCheckedChange(!checked)
        }}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          "disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "bg-green-500" : "bg-muted-foreground/30",
          label ? undefined : className,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
            checked ? "translate-x-[18px]" : "translate-x-[3px]",
          )}
        />
      </button>
    )

    if (!label) return button

    return (
      <span className={cn("inline-flex items-center gap-3", className)}>
        {button}
        <label
          id={labelId}
          htmlFor={buttonId}
          className={cn("text-sm font-medium", disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer")}
        >
          {label}
        </label>
      </span>
    )
  },
)
Switch.displayName = "Switch"
