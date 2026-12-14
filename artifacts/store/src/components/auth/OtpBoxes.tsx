import { useState } from "react";
import { cn } from "@/lib/utils";

interface OtpBoxesProps {
  value: string;
  onChange: (digits: string) => void;
  label: string;
}

/**
 * Six code boxes (Overlays board) drawn behind ONE real input, so paste, SMS autofill
 * (autocomplete="one-time-code"), screen readers and the browser's own editing all keep working.
 * The box that takes the next digit gets an ink ring while the field has focus.
 */
export function OtpBoxes({ value, onChange, label }: OtpBoxesProps) {
  const [focused, setFocused] = useState(false);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const next = Math.min(value.length, 5);

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]{6}"
        maxLength={6}
        autoComplete="one-time-code"
        placeholder="------"
        data-testid="login-otp"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        aria-label={label}
        autoFocus
        className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-base text-transparent caret-transparent opacity-[0.01] outline-none selection:bg-transparent"
      />
      <div className="grid grid-cols-6 gap-2" aria-hidden="true">
        {digits.map((d, i) => (
          <span
            key={i}
            className={cn(
              "tabular flex h-14 items-center justify-center rounded-[10px] border text-[22px] font-bold text-ink transition-[border-color,box-shadow] duration-[120ms] ease-d",
              focused && i === next ? "border-ink shadow-[inset_0_0_0_1px_hsl(var(--foreground))]" : d ? "border-ink/40" : "border-input",
            )}
          >
            {d && <span key={d + i} className="d-pop">{d}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
