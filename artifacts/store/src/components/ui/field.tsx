import * as React from "react"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"

/**
 * A labelled form row: label, one control, an optional hint and an optional error.
 * The control (Input, Textarea, NativeSelect) reads the ids from context, so the label points at it,
 * the hint and error are read out with it (aria-describedby) and an error sets aria-invalid.
 */
export interface FieldContextValue {
  id: string
  describedBy: string | undefined
  invalid: boolean
  required: boolean
  /** A control that brings its own id reports it here, so the label still points at it. */
  setControlId: (id: string | null) => void
}

const FieldContext = React.createContext<FieldContextValue | null>(null)

export function useFieldControl() {
  return React.useContext(FieldContext)
}

/** Joins aria-describedby ids, dropping empty ones. */
export function joinIds(...ids: Array<string | undefined | false>): string | undefined {
  const joined = ids.filter(Boolean).join(" ")
  return joined === "" ? undefined : joined
}

/**
 * Props a control spreads onto its element. Explicit props win over the Field's values, except that
 * aria-describedby keeps both the Field's ids and the caller's.
 */
export function useControlProps(props: {
  id?: string
  required?: boolean
  "aria-invalid"?: React.AriaAttributes["aria-invalid"]
  "aria-describedby"?: string
}) {
  const field = useFieldControl()
  const setControlId = field?.setControlId
  React.useLayoutEffect(() => {
    if (!setControlId || props.id === undefined) return
    setControlId(props.id)
    return () => setControlId(null)
  }, [setControlId, props.id])
  const invalidProp = props["aria-invalid"]
  const invalid = invalidProp === undefined ? Boolean(field?.invalid) : invalidProp === true || invalidProp === "true"
  return {
    id: props.id ?? field?.id,
    required: props.required ?? (field?.required || undefined),
    "aria-invalid": invalid || undefined,
    "aria-describedby": joinIds(field?.describedBy, props["aria-describedby"]),
  }
}

export interface FieldProps {
  label: React.ReactNode
  hint?: React.ReactNode
  /** Shown under the control in the danger colour. A non-empty error marks the control invalid. */
  error?: React.ReactNode
  required?: boolean
  /** Use when the control needs a known id (for example a test or an external label). */
  id?: string
  className?: string
  children: React.ReactNode
}

export function Field({ label, hint, error, required = false, id, className, children }: FieldProps) {
  const autoId = React.useId()
  const d = useThemeD()
  const controlId = id ?? `field-${autoId}`
  const [ownControlId, setControlId] = React.useState<string | null>(null)
  const hintId = hint ? `${controlId}-hint` : undefined
  const hasError = error !== undefined && error !== null && error !== false && error !== ""
  const errorId = hasError ? `${controlId}-error` : undefined
  const value = React.useMemo<FieldContextValue>(
    () => ({ id: controlId, describedBy: joinIds(hintId, errorId), invalid: hasError, required, setControlId }),
    [controlId, hintId, errorId, hasError, required],
  )

  return (
    <FieldContext.Provider value={value}>
      <div className={cn(d ? "space-y-1.5" : "space-y-1", className)}>
        <label htmlFor={ownControlId ?? controlId} className="block text-sm font-medium">
          {label}
          {required && (
            <span aria-hidden="true" className="ml-0.5 text-destructive">
              *
            </span>
          )}
        </label>
        {children}
        {hint && (
          <p id={hintId} className={d ? "text-[13px] leading-snug text-muted-foreground" : "text-xs text-muted-foreground"}>
            {hint}
          </p>
        )}
        {hasError && (
          <p id={errorId} className={d ? "text-[13px] leading-snug text-destructive" : "text-xs text-destructive"}>
            {error}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  )
}
