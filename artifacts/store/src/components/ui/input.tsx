import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { useControlProps } from "@/components/ui/field"
import { useThemeD } from "@/components/ui/use-theme-d"

/**
 * Text-like controls in the shop's current look. The default size is the most common admin input today
 * ("w-full px-3 py-2 rounded-lg border border-border bg-background text-sm … focus:ring-2 focus:ring-ring").
 * `sm` matches dense table and toolbar inputs. `touch` is for the till and phone screens: 48 px tall and
 * 16 px text, so iOS does not zoom in on focus.
 */
export const controlVariants = cva(
  "w-full rounded-lg border border-border bg-background text-foreground placeholder:text-muted-foreground " +
    "focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 " +
    "aria-[invalid=true]:border-destructive aria-[invalid=true]:focus:ring-destructive",
  {
    variants: {
      size: {
        default: "px-3 py-2 text-sm",
        sm: "px-2.5 py-1.5 text-xs",
        touch: "min-h-12 px-3 py-2 text-base",
      },
    },
    defaultVariants: { size: "default" },
  },
)

/**
 * Design D (see use-theme-d.ts): 10 px radius, input-coloured line, 44 px tall (48 px `touch`), and on
 * focus the line turns into a 2 px accent edge (1 px border + 1 px ring, so nothing moves).
 * Phones get 16 px text so iOS does not zoom in on focus.
 */
export const controlVariantsD = cva(
  "w-full rounded-[10px] border border-input bg-background text-foreground placeholder:text-muted-foreground " +
    "transition-[border-color,box-shadow] duration-[var(--d-change,220ms)] ease-d motion-reduce:transition-none hover:border-foreground/30 " +
    "focus:outline-none focus:border-ring focus:ring-1 focus:ring-ring focus:hover:border-ring " +
    "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 " +
    "aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-destructive " +
    "aria-[invalid=true]:hover:border-destructive aria-[invalid=true]:focus:border-destructive " +
    "aria-[invalid=true]:focus:hover:border-destructive aria-[invalid=true]:focus:ring-destructive",
  {
    variants: {
      size: {
        default: "min-h-11 px-3.5 py-2 text-sm max-md:text-base",
        sm: "min-h-9 px-2.5 py-1.5 text-[13px]",
        touch: "min-h-12 px-3.5 py-2 text-base",
      },
    },
    defaultVariants: { size: "default" },
  },
)

export type ControlSize = NonNullable<VariantProps<typeof controlVariants>["size"]>

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: ControlSize
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, size, type = "text", ...props }, ref) => {
    const control = useControlProps(props)
    const d = useThemeD()
    return (
      <input
        ref={ref}
        type={type}
        {...props}
        {...control}
        className={cn((d ? controlVariantsD : controlVariants)({ size }), className)}
      />
    )
  },
)
Input.displayName = "Input"

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  size?: ControlSize
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, size, rows = 3, ...props }, ref) => {
    const control = useControlProps(props)
    const d = useThemeD()
    return (
      <textarea
        ref={ref}
        rows={rows}
        {...props}
        {...control}
        className={cn((d ? controlVariantsD : controlVariants)({ size }), "min-h-16 resize-y", className)}
      />
    )
  },
)
Textarea.displayName = "Textarea"

export interface NativeSelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  size?: ControlSize
}

/** A plain `<select>`: native keyboard, screen-reader and phone pickers, no extra library. */
export const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, size, children, ...props }, ref) => {
    const control = useControlProps(props)
    const d = useThemeD()
    return (
      <select ref={ref} {...props} {...control} className={cn((d ? controlVariantsD : controlVariants)({ size }), className)}>
        {children}
      </select>
    )
  },
)
NativeSelect.displayName = "NativeSelect"
