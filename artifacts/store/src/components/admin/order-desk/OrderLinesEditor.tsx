import { useState } from "react";
import type { CounterLookupItem } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { Money } from "@/components/ui/money";

/** One order line on a manual-order or edit form: a kept line (item_id) or a new one (product and variant). */
export interface DeskLine {
  key: string;
  item_id?: string;
  product_id?: string;
  variant_id?: string;
  title: string;
  detail: string;
  price: number;
  quantity: number;
}

export const MAX_LINE_QUANTITY = 99;

/** The sum of the shown lines in qəpik-safe arithmetic. */
export function linesSubtotal(lines: DeskLine[]): number {
  return lines.reduce((sum, l) => sum + Math.round(l.price * 100) * l.quantity, 0) / 100;
}

/**
 * Adds a picked variant: a line already holding that variant (new or kept) gets one more unit,
 * up to the line limit, so a variant never shows twice.
 */
export function addVariantLine(lines: DeskLine[], picked: Omit<DeskLine, "key" | "quantity">): DeskLine[] {
  const at = lines.findIndex((l) => picked.variant_id && l.variant_id === picked.variant_id);
  if (at >= 0) {
    return lines.map((l, i) => (i === at ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, l.quantity + 1) } : l));
  }
  return [...lines, { ...picked, key: `new-${picked.variant_id ?? picked.product_id}`, quantity: 1 }];
}

/** A lookup result as a new line, priced at today's price (the server prices it again on save). */
export function lineFromLookup(item: CounterLookupItem): Omit<DeskLine, "key" | "quantity"> {
  return {
    product_id: item.product_id,
    variant_id: item.variant_id,
    title: item.title,
    detail: [item.options.map((o) => o.value).filter(Boolean).join(" · "), item.sku].filter(Boolean).join(" · "),
    price: Number(item.price),
  };
}

export function OrderLinesEditor({
  lines,
  onChange,
  disabled = false,
}: {
  lines: DeskLine[];
  onChange: (lines: DeskLine[]) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  // Line keys whose typed number was cut to the limit, so the note stays until a valid number is typed.
  const [capped, setCapped] = useState<Set<string>>(new Set());
  if (!lines.length) return <p className="text-sm text-muted-foreground">{t("Admin.OrderDesk.noLines")}</p>;

  const setQuantity = (key: string, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    const n = digits === "" ? 1 : Math.max(1, Math.min(MAX_LINE_QUANTITY, Number(digits)));
    setCapped((prev) => {
      const next = new Set(prev);
      if (digits !== "" && Number(digits) > MAX_LINE_QUANTITY) next.add(key); else next.delete(key);
      return next;
    });
    onChange(lines.map((l) => (l.key === key ? { ...l, quantity: n } : l)));
  };

  return (
    <ul className="divide-y divide-border rounded-[12px] border border-border">
      {lines.map((line) => {
        const qtyId = `qty-${line.key}`;
        return (
          <li key={line.key} className="d-rise flex flex-wrap items-center gap-3 px-3 py-3 md:px-4">
            {/* Phone: the name has a row of its own, so it stays readable beside the count, sum and remove controls. */}
            <div className="min-w-0 basis-full sm:flex-1">
              <p className="line-clamp-2 text-sm font-medium text-ink sm:line-clamp-1">{line.title}</p>
              <p className="text-xs text-muted-foreground">
                {[line.detail, t("Admin.OrderDesk.unitPrice").replace("{price}", `${line.price.toFixed(2)} AZN`)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor={qtyId} className="text-xs text-muted-foreground">{t("Admin.OrderDesk.quantity")}</label>
              <input
                id={qtyId}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                required
                disabled={disabled}
                value={String(line.quantity)}
                onChange={(e) => setQuantity(line.key, e.target.value)}
                aria-describedby={capped.has(line.key) ? `${qtyId}-max` : undefined}
                className="h-11 w-16 rounded-[10px] border border-input bg-background px-2 text-right text-base tabular text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10 md:text-sm"
              />
            </div>
            {capped.has(line.key) && (
              <p id={`${qtyId}-max`} role="status" className="basis-full text-xs text-warning">
                {t("Admin.OrderDesk.quantityMax").replace("{max}", String(MAX_LINE_QUANTITY))}
              </p>
            )}
            <Money value={(Math.round(line.price * 100) * line.quantity) / 100} className="ml-auto w-24 text-right text-sm font-semibold text-ink sm:ml-0" />
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(lines.filter((l) => l.key !== line.key))}
              aria-label={`${t("Admin.OrderDesk.remove")}: ${line.title}`}
              className="d-press min-h-11 rounded-[10px] border border-input px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-ink disabled:opacity-50 md:min-h-9"
            >
              {t("Admin.OrderDesk.remove")}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
