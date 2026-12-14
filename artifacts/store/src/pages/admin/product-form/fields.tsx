import { useId } from "react";
import { cn } from "@/lib/utils";

import { controlVariantsD } from "@/components/ui/input";
import { D_LABEL } from "@/lib/design/d-classes";
function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return <p id={id} role="alert" className="d-fade mt-1.5 text-xs text-destructive">{error}</p>;
}

export function F({ id, label, value, onChange, placeholder, error, list }: {
  id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; error?: string; list?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errId = `${inputId}-err`;
  return (
    <div>
      <label htmlFor={inputId} className={D_LABEL}>{label}</label>
      <input
        id={inputId}
        type="text"
        value={value}
        list={list}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? errId : undefined}
        className={controlVariantsD()}
      />
      <FieldError id={errId} error={error} />
    </div>
  );
}

export function DecimalField({ id, label, value, onChange, placeholder, error, min = 0, required = false, suffix, className }: {
  id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; error?: string; min?: number; required?: boolean;
  /** Unit shown inside the field on the right, e.g. "AZN". */
  suffix?: string; className?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errId = `${inputId}-err`;
  return (
    <div className={className}>
      <label htmlFor={inputId} className={D_LABEL}>{label}</label>
      <div className="relative">
        <input
          id={inputId}
          type="number"
          inputMode="decimal"
          min={min}
          step={0.01}
          required={required}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? "true" : "false"}
          aria-describedby={error ? errId : undefined}
          className={cn(controlVariantsD(), "tabular-nums", suffix && "pr-14")}
        />
        {suffix && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
      <FieldError id={errId} error={error} />
    </div>
  );
}

export function N({ label, value, onChange, integer, placeholder }: { label: string; value: number; onChange: (v: number) => void; integer?: boolean; placeholder?: string }) {
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId} className={D_LABEL}>{label}</label>
      <input id={inputId} type="number" inputMode={integer ? "numeric" : "decimal"} min={0} step={integer ? 1 : 0.01} value={value || ""} placeholder={placeholder}
        onChange={(e) => onChange(integer ? parseInt(e.target.value) || 0 : parseFloat(e.target.value) || 0)}
        className={cn(controlVariantsD(), "tabular-nums")} />
    </div>
  );
}
