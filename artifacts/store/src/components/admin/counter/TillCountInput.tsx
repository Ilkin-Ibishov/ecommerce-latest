import { useEffect, useId, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { isValidCount } from "./till-checks";

// "I counted, there are N" on a line short of on hand (S4 AC 11, rules 03-stock.md §3). The sale then
// posts with a stocktake_correction by the seller; an empty box sends the sale without one (needs_owner).
export function TillCountInput({ onHand, cartQuantity, value, disabled, onChange }: {
  onHand: number;
  cartQuantity: number;
  value: number | null | undefined;
  disabled: boolean;
  onChange: (n: number | null) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [text, setText] = useState(value != null ? String(value) : "");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(value != null ? String(value) : ""); }, [value]);

  // Checked when the seller leaves the box, cleared while typing (validate after interaction).
  const commit = () => {
    const trimmed = text.trim();
    if (trimmed === "") { setInvalid(false); onChange(null); return; }
    const n = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
    const ok = isValidCount(n, onHand, cartQuantity);
    setInvalid(!ok);
    onChange(ok ? n : null);
  };

  const range = (key: "Admin.Counter.tillCountHint" | "Admin.Counter.tillCountInvalid") =>
    t(key).replace("{n}", String(onHand)).replace("{max}", String(cartQuantity));

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={id} className="font-medium">{t("Admin.Counter.tillCountLabel")}</label>
      <input
        id={id}
        name="counted_quantity"
        type="text"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        disabled={disabled}
        value={text}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-help`}
        onChange={(e) => { setText(e.target.value); setInvalid(false); }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); commit(); }
        }}
        className="w-16 rounded-md border border-border bg-background px-2 py-1 text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
      />
      <span id={`${id}-help`} role="status" className={invalid ? "text-destructive" : "text-muted-foreground"}>
        {invalid ? range("Admin.Counter.tillCountInvalid") : range("Admin.Counter.tillCountHint")}
      </span>
    </div>
  );
}
