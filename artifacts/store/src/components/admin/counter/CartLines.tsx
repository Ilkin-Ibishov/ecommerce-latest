import { useState, useEffect } from "react";
import { Minus, Plus, Trash2, AlertTriangle } from "lucide-react";
import type { LineDiscount } from "@workspace/counter-pricing";
import type { CartLine } from "./types";
import { MAX_QUANTITY, MAX_UNIT_PRICE, parseUnitPrice, resolveQuantityInput } from "./counter-input";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { TillCountInput } from "./TillCountInput";
import { correctableLineKeys } from "./till-checks";
import { BoxPartsNote } from "./BoxPartsNote";
import { LineDiscountControl } from "./LineDiscountControl";

import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
function QuantityCell({
  quantity,
  disabled,
  onChange,
  invalidMessageId,
  onInvalid,
}: {
  quantity: number;
  disabled: boolean;
  onChange: (q: number) => void;
  invalidMessageId?: string; // set while the line's "not a valid quantity" message shows
  onInvalid: (invalid: boolean) => void;
}) {
  const { t } = useI18n();
  const [val, setVal] = useState<string>(String(quantity));

  useEffect(() => {
    setVal(String(quantity));
  }, [quantity]);

  // An invalid entry still snaps back to the line's quantity, but now says why.
  const commit = () => {
    const { quantity: q, rejected } = resolveQuantityInput(val, quantity);
    onInvalid(rejected);
    setVal(String(q));
    if (q !== quantity) {
      onChange(q);
    }
  };

  return (
    <input
      type="number"
      min={1}
      max={MAX_QUANTITY}
      step={1}
      disabled={disabled}
      value={val}
      aria-label={t("Admin.Counter.quantity")}
      aria-describedby={invalidMessageId}
      onChange={(e) => { setVal(e.target.value); onInvalid(false); }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        }
      }}
      className="h-11 w-14 rounded-[10px] border border-input bg-background px-1 text-center text-base font-semibold tabular-nums text-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:outline-none focus:ring-2 focus:ring-ring md:h-10"
    />
  );
}

// The seller may sell at a price other than the list price (a little more for a customer who
// can pay it, a little less to close a sale). The list price stays visible beside it.
function PriceCell({ line, disabled, allowZeroPrice, invalid, onChange, invalidMessageId, onInvalid, minPrice }: {
  line: CartLine;
  disabled: boolean;
  allowZeroPrice: boolean;
  invalid: boolean;
  onChange: (p: number) => void;
  invalidMessageId?: string;
  /** false when the typed price is fine; "belowMin" when it is under `minPrice` (a gift box, #781). */
  onInvalid: (invalid: boolean | "belowMin") => void;
  minPrice?: number;
}) {
  const { t } = useI18n();
  const [val, setVal] = useState<string>(line.unit_price.toFixed(2));
  useEffect(() => {
    setVal(line.unit_price.toFixed(2));
  }, [line.unit_price]);

  const commit = () => {
    const parsed = parseUnitPrice(val, allowZeroPrice);
    const belowMin = parsed !== null && minPrice !== undefined && parsed < minPrice;
    const p = belowMin ? null : parsed;
    onInvalid(belowMin ? "belowMin" : p === null);
    if (p === null) {
      setVal(line.unit_price.toFixed(2));
      return;
    }
    setVal(p.toFixed(2));
    if (p !== line.unit_price) onChange(p);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      disabled={disabled}
      value={val}
      aria-label={t("Admin.Counter.unitPrice")}
      aria-invalid={invalid || undefined}
      aria-describedby={invalidMessageId}
      onChange={(e) => { setVal(e.target.value); onInvalid(false); }}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        }
      }}
      className="h-11 w-20 rounded-[8px] border border-input bg-background px-2 text-right tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10"
    />
  );
}

// The cart with the two warnings the cashier needs before payment (M3 spec §7, §8):
// more than the system's on-hand (the sale will need the owner), and selling reserved stock.
export function CartLines({ lines, nets, discounts, locked, allowZeroPrice = true, overridesLimits = false, onQuantity, onPrice, onDiscount, onRemove, onCounted, newestVariantId = null }: {
  lines: CartLine[];
  nets: number[]; // each line after its own discount, before the sale discount
  discounts: number[]; // AZN off each line by its own discount
  locked: boolean;
  allowZeroPrice?: boolean;
  /** discounts.override (#541): lifts the seller's limits, including the gift box price floor (#781). */
  overridesLimits?: boolean;
  onQuantity: (key: string, quantity: number) => void;
  onPrice: (key: string, price: number) => void;
  onDiscount: (key: string, discount: LineDiscount | null) => void;
  onRemove: (key: string) => void;
  onCounted: (key: string, counted: number | null) => void;
  /** The product added last: its line is tinted, because the list it came from has closed (TILL-1). */
  newestVariantId?: string | null;
}) {
  const { t } = useI18n();
  // One quantity is edited at a time, so one line at most shows the invalid-quantity message.
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  const [invalidPriceKey, setInvalidPriceKey] = useState<string | null>(null);
  const [belowBoxKey, setBelowBoxKey] = useState<string | null>(null);
  if (lines.length === 0) {
    return (
      <EmptyState variant="compact" as="p" title={t("Admin.Counter.cartEmpty")} message={t("Admin.SellUi.cartEmptyHint")} className="py-10" />
    );
  }
  const qtyByVariant = new Map<string, number>();
  lines.forEach((l) => qtyByVariant.set(l.variant_id, (qtyByVariant.get(l.variant_id) ?? 0) + l.quantity));
  const correctable = correctableLineKeys(lines);

  return (
    <ul className="divide-y divide-border">
      {lines.map((line, i) => {
        const total = qtyByVariant.get(line.variant_id) ?? line.quantity;
        const overOnHand = line.available !== null && total > line.on_hand;
        const overAvailable = !overOnHand && line.available !== null && total > line.available && line.reservations.length > 0;
        const invalid = invalidKey === line.key;
        const invalidId = `qty-invalid-${line.key}`;
        const priceInvalid = invalidPriceKey === line.key;
        const priceInvalidId = `price-invalid-${line.key}`;
        const diff = Math.round((line.unit_price - line.list_price) * 100) / 100;
        // Rules §11 (#781): a gift box takes no line discount, and only someone with discounts.override sells it below
        // its own price (the database refuses the rest, ST137); the till says so before the sale is sent.
        const isBox = Boolean(line.box_parts);
        return (
          <li key={line.key} data-variant={line.variant_id}
            className={cn("d-rise -mx-4 scroll-mb-28 scroll-mt-20 px-4 py-3 transition-colors duration-[220ms] md:-mx-5 md:px-5 lg:scroll-mb-6", line.variant_id === newestVariantId && "bg-primary/[0.07]")}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap">
              <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                <p className="truncate font-medium text-ink">{line.title}</p>
                <BoxPartsNote parts={line.box_parts} label={t("Admin.GiftBoxes.inBox")} />
                {line.options && <p className="text-sm text-muted-foreground">{line.options}</p>}
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" aria-label={t("Admin.Counter.decrease")} disabled={locked || line.quantity <= 1}
                  onClick={() => onQuantity(line.key, line.quantity - 1)}
                  className="d-press flex size-11 items-center justify-center rounded-[10px] border border-input bg-background text-ink hover:bg-muted disabled:opacity-40 md:size-10"><Minus className="h-4 w-4" /></button>
                <QuantityCell
                  quantity={line.quantity}
                  disabled={locked}
                  onChange={(q) => onQuantity(line.key, q)}
                  invalidMessageId={invalid ? invalidId : undefined}
                  onInvalid={(bad) => setInvalidKey((k) => (bad ? line.key : k === line.key ? null : k))}
                />
                <button type="button" aria-label={t("Admin.Counter.increase")} disabled={locked || line.quantity >= MAX_QUANTITY}
                  onClick={() => onQuantity(line.key, line.quantity + 1)}
                  className="d-press flex size-11 items-center justify-center rounded-[10px] border border-input bg-background text-ink hover:bg-muted disabled:opacity-40 md:size-10"><Plus className="h-4 w-4" /></button>
              </div>
              <p className="ml-auto w-24 text-right font-semibold tabular-nums text-ink">{(nets[i] ?? 0).toFixed(2)}</p>
              <button type="button" aria-label={t("Admin.Counter.remove")} disabled={locked}
                // The second click of a double click lands on the next line's bin, which has just moved up.
                onClick={(e) => { if (e.detail <= 1) onRemove(line.key); }}
                className="d-press flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 md:size-10">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground">
              <PriceCell line={line} disabled={locked} allowZeroPrice={allowZeroPrice} invalid={priceInvalid}
                minPrice={isBox && !overridesLimits ? line.list_price : undefined}
                onChange={(p) => onPrice(line.key, p)}
                invalidMessageId={priceInvalid ? priceInvalidId : undefined}
                onInvalid={(bad) => {
                  setInvalidPriceKey((k) => (bad ? line.key : k === line.key ? null : k));
                  setBelowBoxKey((k) => (bad === "belowMin" ? line.key : k === line.key ? null : k));
                }} />
              AZN
              {diff !== 0 && (
                <Badge variant={diff > 0 ? "success" : "warning"} className="px-1.5 py-0">
                  {t("Admin.Counter.priceChanged").replace("{list}", line.list_price.toFixed(2)).replace("{diff}", `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(2)}`)}
                </Badge>
              )}
              {/* Rules §5: a gift box takes no discount on top, and the line says so where the discount would be. */}
              {isBox
                ? <span className="pl-1">{t("Admin.Counter.lineDiscountBox")}</span>
                : <LineDiscountControl line={line} amount={discounts[i] ?? 0} disabled={locked} onChange={(d) => onDiscount(line.key, d)} />}
            </div>
            {/* Always rendered so a screen reader hears the text change, not a node appear. */}
            <p id={invalidId} role="status" className={invalid ? "mt-1 text-sm text-destructive" : undefined}>
              {invalid && t("Admin.Counter.quantityInvalid").replace("{max}", String(MAX_QUANTITY))}
            </p>
            <p id={priceInvalidId} role="status" className={priceInvalid ? "mt-1 text-sm text-destructive" : undefined}>
              {priceInvalid && (belowBoxKey === line.key
                ? t("Admin.Counter.boxBelowPrice")
                : t(allowZeroPrice ? "Admin.Counter.priceInvalid" : "Admin.Counter.priceInvalidPositive").replace("{max}", String(MAX_UNIT_PRICE)))}
            </p>
            {overOnHand && (
              <p className="mt-2 flex items-start gap-1.5 rounded-[10px] bg-warning/10 px-3 py-2 text-sm text-warning-text">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {t("Admin.Counter.stockWarningOnHand").replace("{n}", String(line.on_hand))}
              </p>
            )}
            {correctable.has(line.key) && (
              <TillCountInput onHand={line.on_hand} cartQuantity={total} value={line.counted_quantity}
                disabled={locked} onChange={(n) => onCounted(line.key, n)} />
            )}
            {overAvailable && (
              <p className="mt-2 flex items-start gap-1.5 rounded-[10px] bg-warning/10 px-3 py-2 text-sm text-warning-text">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {t("Admin.Counter.stockWarningReserved").replace("{reservations}", line.reservations.map((r) => `${r.customer_name} (${r.quantity}, ${r.reservation_number})`).join(", "))}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
