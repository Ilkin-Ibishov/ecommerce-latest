import { useI18n } from "@/lib/i18n/context";

type OrderItem = { id: string; quantity: number; product_title_snapshot?: string | null; sku_snapshot?: string | null };

/** S4 (AC 8): units of each line the customer refused at the door, sent with the delivered status. */
export function RefusedLinesInput({
  items, refused, setRefused, disabled,
}: {
  items: OrderItem[];
  refused: Record<string, string>;
  setRefused: (next: Record<string, string>) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <fieldset className="space-y-3 rounded-[10px] bg-muted p-3 md:p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold text-ink">{t("Admin.OrderDetail.refusedLinesTitle")}</legend>
      <p id="refused-lines-hint" className="text-xs text-muted-foreground">{t("Admin.OrderDetail.refusedLinesHint")}</p>
      {items.map((item) => {
        const name = item.product_title_snapshot ?? item.sku_snapshot ?? item.id.slice(0, 8);
        const inputId = `refused-${item.id}`;
        return (
          <div key={item.id} className="flex items-center gap-3 flex-wrap">
            <label htmlFor={inputId} className="min-w-[180px] flex-1 text-sm text-ink">
              {t("Admin.OrderDetail.refusedUnitsLabel").replace("{name}", `${name} ×${item.quantity}`)}
            </label>
            <input
              id={inputId}
              type="number"
              inputMode="numeric"
              min={0}
              max={item.quantity}
              step={1}
              value={refused[item.id] ?? ""}
              onChange={(e) => setRefused({ ...refused, [item.id]: e.target.value })}
              placeholder="0"
              aria-describedby="refused-lines-hint"
              className="tabular w-24 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10 user-invalid:border-destructive"
            />
          </div>
        );
      })}
    </fieldset>
  );
}

/** The refused lines to send: lines with a number above 0. A fraction or too many is left for the API to refuse. */
export function refusedLinesPayload(refused: Record<string, string>): { item_id: string; quantity: number }[] {
  return Object.entries(refused)
    .map(([item_id, value]) => ({ item_id, quantity: Number(value) }))
    .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
}
