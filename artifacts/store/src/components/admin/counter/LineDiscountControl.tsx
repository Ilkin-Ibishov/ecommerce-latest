import { useEffect, useRef, useState } from "react";
import { Tag, X } from "lucide-react";
import type { LineDiscount } from "@workspace/counter-pricing";
import type { CartLine } from "./types";
import { formatPercent, lineDiscountTooLarge, lineGross, parseLineDiscount } from "./line-discount";
import { useI18n } from "@/lib/i18n/context";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatAzn } from "@/lib/format-money";

const TYPES = [{ value: "percent", label: "%" }, { value: "amount", label: "AZN" }] as const;

// A cart line's own discount, on the line's price row: a button until it is needed, then a number, % or AZN, and remove.
// Once applied it is a chip that says the amount and opens the number again. Enter or leaving the control applies the number; moving from the number to % / AZN does not, so 150 can be typed before AZN is picked.
export function LineDiscountControl({ line, amount, disabled, onChange }: {
  line: CartLine;
  amount: number; // AZN off the line, worked out by the shared pricing module
  disabled: boolean;
  onChange: (discount: LineDiscount | null) => void;
}) {
  const { t } = useI18n();
  const discount = line.discount ?? null;
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<LineDiscount["type"]>(discount?.type ?? "percent");
  const [text, setText] = useState(discount ? String(discount.value) : "");
  const [invalid, setInvalid] = useState<LineDiscount["type"] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Safari does not focus a pressed button, so a blur alone cannot tell "% / AZN pressed" from "left the control".
  const pressedInside = useRef(false);
  const gross = lineGross(line);
  const tooLarge = lineDiscountTooLarge(line);
  // A discount left larger than its line stays open until it is fixed.
  const editing = open || tooLarge;
  const messageId = `line-discount-message-${line.key}`;

  const showApplied = () => {
    setType(discount?.type ?? "percent");
    setText(discount ? String(discount.value) : "");
  };
  useEffect(showApplied, [discount?.type, discount?.value]);
  // A refusal is about the line as it was; a new quantity or price starts clean.
  useEffect(() => setInvalid(null), [gross]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  // What is typed, taken as `unit`: applied (true), or refused with the reason (false).
  const apply = (unit: LineDiscount["type"]): boolean => {
    // An amount that became larger than its line stays as typed: its own message already says what to do.
    if (tooLarge && unit === "amount" && text === String(discount?.value)) return true;
    const value = parseLineDiscount(text, unit, gross);
    setInvalid(value === null ? unit : null);
    if (value === null) return false;
    if (unit !== discount?.type || value !== discount.value) onChange({ type: unit, value });
    else showApplied();
    setOpen(false);
    return true;
  };

  // Leaving the control: an empty number takes the discount off, a refused one goes back to the last value.
  const leave = () => {
    if (text.trim() === "") {
      setInvalid(null);
      setType("percent");
      setOpen(false);
      if (discount) onChange(null);
    } else if (!apply(type)) {
      if (discount) showApplied();
      else setText("");
    }
  };

  // % or AZN pressed. The focus never stays on it: a scanner types into whatever has the focus, and that scan is lost.
  const pickUnit = (unit: LineDiscount["type"]) => {
    setType(unit);
    if (text.trim() === "" || !apply(unit)) inputRef.current?.focus();
    else blurInside();
  };

  // Gives the focus back to the scan box without applying what is typed a second time.
  const blurInside = () => {
    pressedInside.current = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    pressedInside.current = false;
  };

  const remove = () => {
    blurInside();
    setInvalid(null);
    setText("");
    setType("percent");
    setOpen(false);
    onChange(null);
  };

  const max = gross.toFixed(2);
  const message = invalid === "percent" ? t("Admin.Counter.lineDiscountPercentInvalid")
    : invalid === "amount" ? t("Admin.Counter.lineDiscountAmountInvalid").replace("{max}", max)
    : tooLarge ? t("Admin.Counter.lineDiscountTooLarge").replace("{max}", max) : "";

  return (
    <>
      {!editing && !discount ? (
        <button type="button" disabled={disabled} onClick={() => setOpen(true)}
          className="d-press inline-flex min-h-11 items-center gap-1.5 rounded-[8px] px-2 text-sm text-muted-foreground hover:bg-muted hover:text-ink disabled:opacity-40 md:min-h-10">
          <Tag className="size-4" aria-hidden /> {t("Admin.Counter.lineDiscount")}
        </button>
      ) : !editing && discount ? (
        <span className="d-pop inline-flex max-w-full items-center rounded-[8px] bg-success/10 text-success">
          <button type="button" disabled={disabled} onClick={() => setOpen(true)}
            className="tabular min-h-11 rounded-[8px] py-1 pl-3 pr-1 text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:min-h-10">
            {t("Admin.Counter.lineDiscount")}{discount.type === "percent" && ` ${formatPercent(discount.value)}`} · −{formatAzn(amount)}
          </button>
          <button type="button" disabled={disabled} aria-label={t("Admin.Counter.lineDiscountRemove")} onClick={remove}
            className="d-press flex size-11 items-center justify-center rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 md:size-10">
            <X className="size-4" aria-hidden />
          </button>
        </span>
      ) : (
        <div role="group" aria-label={`${t("Admin.Counter.lineDiscount")}: ${line.title}`}
          className="flex flex-wrap items-center gap-2"
          onPointerDown={(e) => { pressedInside.current = (e.target as HTMLElement).closest("button") !== null; }}
          onClick={(e) => {
            pressedInside.current = false;
            // The unit that is already chosen reports no change, but the press still means "take this number".
            const unit = (e.target as HTMLElement).closest('[role="radio"]');
            if (unit && unit === document.activeElement) pickUnit(type);
          }}
          onBlur={(e) => {
            const stays = pressedInside.current || e.currentTarget.contains(e.relatedTarget);
            pressedInside.current = false;
            if (!stays) leave();
          }}>
          <input ref={inputRef} type="text" inputMode="decimal" disabled={disabled} value={text}
            aria-label={t("Admin.Counter.lineDiscount")} aria-invalid={message !== "" || undefined}
            aria-describedby={message ? messageId : undefined}
            onChange={(e) => { setText(e.target.value); setInvalid(null); }}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.currentTarget.blur(); // applies it, and the scan box takes the focus back
            }}
            className="h-11 w-20 rounded-[8px] border border-input bg-background px-2 text-right tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 md:h-10" />
          <SegmentedControl options={TYPES} value={type} disabled={disabled} className="w-32"
            aria-label={t("Admin.Counter.lineDiscountUnit")}
            onValueChange={pickUnit} />
          <button type="button" disabled={disabled} aria-label={t("Admin.Counter.lineDiscountRemove")} onClick={remove}
            className="d-press flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-ink disabled:opacity-40 md:size-10">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}
      {/* Always rendered so a screen reader hears the text change, not a node appear. */}
      <p id={messageId} role="status" className={message ? "basis-full text-sm text-destructive" : "sr-only"}>{message}</p>
    </>
  );
}
