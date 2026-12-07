import { useId } from "react";

export function F({ id, label, value, onChange, placeholder, error, list }: {
  id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; error?: string; list?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errId = `${inputId}-err`;
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium mb-1">{label}</label>
      <input
        id={inputId}
        type="text"
        value={value}
        list={list}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? errId : undefined}
        className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
          error ? "border-destructive" : "border-border"
        }`}
      />
      {error && <p id={errId} role="alert" className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  );
}

export function DecimalField({ id, label, value, onChange, placeholder, error, min = 0, required = false }: {
  id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; error?: string; min?: number; required?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errId = `${inputId}-err`;
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium mb-1">{label}</label>
      <input
        id={inputId}
        type="number"
        min={min}
        step={0.01}
        required={required}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? errId : undefined}
        className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
          error ? "border-destructive" : "border-border"
        }`}
      />
      {error && <p id={errId} role="alert" className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  );
}

export function N({ label, value, onChange, integer, placeholder }: { label: string; value: number; onChange: (v: number) => void; integer?: boolean; placeholder?: string }) {
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium mb-1">{label}</label>
      <input id={inputId} type="number" min={0} step={integer ? 1 : 0.01} value={value || ""} placeholder={placeholder}
        onChange={(e) => onChange(integer ? parseInt(e.target.value) || 0 : parseFloat(e.target.value) || 0)}
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
    </div>
  );
}
