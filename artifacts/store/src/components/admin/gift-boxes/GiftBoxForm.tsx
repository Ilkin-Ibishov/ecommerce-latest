import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { LookupBox } from "@/components/admin/counter/LookupBox";
import { VariantPicker } from "@/components/admin/counter/VariantPicker";
import { optionLabel, type LookupItem } from "@/components/admin/counter/types";
import { draftReady, type GiftBoxDraft } from "@/lib/gift-boxes";

// The owner's gift box form (S13 AC 1-2): name, price, SKU, barcode and 2-20 parts with their counts.
// partsLocked: the box has stock or an open batch, so the parts list is shown but cannot change.
export function GiftBoxForm({ draft, onChange, onSave, onCancel, saving, error, partsLocked }: {
  draft: GiftBoxDraft;
  onChange: (d: GiftBoxDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
  partsLocked?: boolean;
}) {
  const { t } = useI18n();
  const [picker, setPicker] = useState<LookupItem[] | null>(null);
  const field = "mt-1 w-full rounded border border-border bg-background px-2 py-1.5";

  const addPart = (item: LookupItem) => {
    setPicker(null);
    if (draft.parts.some((p) => p.variant_id === item.variant_id) || draft.parts.length >= 20) return;
    const label = `${item.title} ${optionLabel(item.options)}`.trim();
    onChange({ ...draft, parts: [...draft.parts, { variant_id: item.variant_id, label, quantity: 1, returnable: true }] });
  };
  const setPart = (i: number, patch: Partial<GiftBoxDraft["parts"][number]>) =>
    onChange({ ...draft, parts: draft.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  return (
    <form
      className="space-y-3 rounded-xl border border-border p-4"
      onSubmit={(e) => { e.preventDefault(); if (draftReady(draft) && !saving) onSave(); }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor="gb-name" className="text-sm">{t("Admin.GiftBoxes.name")}
          <input id="gb-name" required maxLength={200} value={draft.name} className={field}
            onChange={(e) => onChange({ ...draft, name: e.target.value })} />
        </label>
        <label htmlFor="gb-price" className="text-sm">{t("Admin.GiftBoxes.price")}
          <input id="gb-price" required type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.price} className={field}
            onChange={(e) => onChange({ ...draft, price: e.target.value })} />
        </label>
        <label htmlFor="gb-sku" className="text-sm">{t("Admin.GiftBoxes.sku")}
          <input id="gb-sku" maxLength={100} value={draft.sku} className={field}
            onChange={(e) => onChange({ ...draft, sku: e.target.value })} />
        </label>
        <label htmlFor="gb-barcode" className="text-sm">{t("Admin.GiftBoxes.barcode")}
          <input id="gb-barcode" maxLength={100} value={draft.barcode} className={field}
            onChange={(e) => onChange({ ...draft, barcode: e.target.value })} />
        </label>
      </div>

      <fieldset className="space-y-2" disabled={partsLocked}>
        <legend className="text-sm font-medium">{t("Admin.GiftBoxes.parts")}</legend>
        {partsLocked
          ? <p className="text-sm text-muted-foreground">{t("Admin.GiftBoxes.lockedParts")}</p>
          : <p className="text-sm text-muted-foreground">{t("Admin.GiftBoxes.partsHint")}</p>}
        {!partsLocked && (
          <LookupBox disabled={!!picker} onResults={(items) => (items.length === 1 ? addPart(items[0]) : setPicker(items))} />
        )}
        <ul className="space-y-1 text-sm">
          {draft.parts.map((p, i) => (
            <li key={p.variant_id} className="flex flex-wrap items-center gap-2">
              <span className="flex-1 min-w-40">{p.label}</span>
              <label className="flex items-center gap-1">
                <span className="sr-only">{t("Admin.GiftBoxes.quantity")}</span>
                <input type="number" inputMode="numeric" min="1" max="99" step="1" value={p.quantity}
                  onChange={(e) => setPart(i, { quantity: Math.min(99, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
                  className="w-16 rounded border border-border bg-background px-2 py-1 text-right" />
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={p.returnable} onChange={(e) => setPart(i, { returnable: e.target.checked })} />
                {t("Admin.GiftBoxes.returnable")}
              </label>
              {!partsLocked && (
                <button type="button" className="text-destructive underline py-3 -my-3 px-1"
                  onClick={() => onChange({ ...draft, parts: draft.parts.filter((_, j) => j !== i) })}>
                  {t("Admin.GiftBoxes.remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </fieldset>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving || !draftReady(draft)}
          className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
          {saving ? t("Admin.GiftBoxes.saving") : t("Admin.GiftBoxes.save")}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg bg-muted px-3 py-2 text-sm disabled:opacity-50">
          {t("Admin.GiftBoxes.cancel")}
        </button>
      </div>
      {picker && <VariantPicker items={picker} onPick={addPart} onClose={() => setPicker(null)} />}
    </form>
  );
}
