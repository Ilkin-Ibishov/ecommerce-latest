import { useId, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";

export type StockReason = "missing" | "damaged";
const REASONS: { value: StockReason; key: string }[] = [
  { value: "missing", key: "Admin.OrderDesk.stockMissing" },
  { value: "damaged", key: "Admin.OrderDesk.stockDamaged" },
];

/** #499 (rules §4): the reason, what happened to the item and the customer's yes for a change at packing. */
export function usePackingEdit() {
  const [reason, setReason] = useState("");
  // Nothing is picked at first: a hurried save must not write stock off for the wrong reason.
  const [stockReason, setStockReason] = useState<StockReason | null>(null);
  const [agreed, setAgreed] = useState(false);
  return {
    reason, setReason, stockReason, setStockReason, agreed, setAgreed,
    ready: reason.trim() !== "" && agreed && stockReason !== null,
    body: () => ({ packing: { reason: reason.trim(), stock_reason: stockReason, customer_agreed: agreed } }),
  };
}

export function PackingEditFields({ packing, disabled }: { packing: ReturnType<typeof usePackingEdit>; disabled: boolean }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className="space-y-3">
      <Field label={t("Admin.OrderDesk.packingReason")} required>
        <Textarea rows={2} maxLength={500} value={packing.reason} disabled={disabled}
          onChange={(e) => packing.setReason(e.target.value)} />
      </Field>
      <fieldset className="space-y-1" disabled={disabled}>
        <legend className="text-sm font-medium text-ink">{t("Admin.OrderDesk.packingStock")}</legend>
        {REASONS.map((r) => (
          <label key={r.value} className="flex items-center gap-2 text-sm">
            <input type="radio" name={`${id}-stock`} value={r.value} checked={packing.stockReason === r.value}
              onChange={() => packing.setStockReason(r.value)} className="h-4 w-4" />
            {t(r.key)}
          </label>
        ))}
      </fieldset>
      <div className="flex items-center gap-2">
        <input id={`${id}-agreed`} type="checkbox" checked={packing.agreed} disabled={disabled}
          onChange={(e) => packing.setAgreed(e.target.checked)} className="h-4 w-4 rounded border-border" />
        <label htmlFor={`${id}-agreed`} className="text-sm">{t("Admin.OrderDesk.packingAgreed")}</label>
      </div>
    </div>
  );
}
