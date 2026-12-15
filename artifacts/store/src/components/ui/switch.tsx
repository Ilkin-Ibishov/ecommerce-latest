import * as React from "react"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"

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
    const d = useThemeD()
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
          d
            ? "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-[var(--d-change,220ms)] ease-d motion-reduce:transition-none before:content-[''] before:absolute before:-inset-y-2.5 before:-inset-x-1 md:before:hidden"
            : "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors motion-reduce:transition-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          "disabled:cursor-not-allowed disabled:opacity-50",
          d ? (checked ? "bg-success" : "bg-input") : checked ? "bg-green-500" : "bg-muted-foreground/30",
          label ? undefined : className,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            d
              ? "inline-block h-5 w-5 rounded-full bg-background shadow-[0_1px_2px_hsl(var(--foreground)/0.2)] transition-transform duration-[var(--d-change,220ms)] ease-d motion-reduce:transition-none"
              : "inline-block h-3.5 w-3.5 rounded-full bg-background transition-transform motion-reduce:transition-none",
            d ? (checked ? "translate-x-[22px]" : "translate-x-[2px]") : checked ? "translate-x-[18px]" : "translate-x-[3px]",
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
