import { useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { Check, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

const REASONS = [
  { value: "manual_adjustment", labelKey: "Admin.StockReasons.manual_adjustment" },
  { value: "stocktake_correction", labelKey: "Admin.StockReasons.stocktake_correction" },
  { value: "damage_write_off", labelKey: "Admin.StockReasons.damage_write_off" },
  { value: "goods_receipt", labelKey: "Admin.StockReasons.goods_receipt" },
  { value: "customer_return", labelKey: "Admin.StockReasons.customer_return" },
  { value: "return_to_supplier", labelKey: "Admin.StockReasons.return_to_supplier" },
];

export function StockCell({ productId, initialStock, variantCount, readOnly = false, onSaved }: {
  productId: string;
  initialStock: number;
  variantCount?: number;
  readOnly?: boolean;
  onSaved: (id: string, stock: number) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(initialStock));
  const [reason, setReason] = useState("manual_adjustment");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (readOnly) {
    return (
      <span
        className={`font-medium text-right w-full inline-flex items-center justify-end gap-1 ${
          initialStock === 0 ? "text-red-400" : initialStock < 5 ? "text-orange-400" : ""
        }`}
      >
        <span>{initialStock}</span>
        {variantCount !== undefined && variantCount > 1 && (
          <span className="text-[10px] font-normal text-muted-foreground">({variantCount})</span>
        )}
      </span>
    );
  }

  if (variantCount !== undefined && variantCount > 1) {
    return (
      <Link
        href={`/admin/products/${productId}/edit`}
        title={t("Admin.StockCell.total").replace("{count}", String(variantCount))}
        className={`font-medium hover:underline text-right w-full inline-flex items-center justify-end gap-1 ${
          initialStock === 0 ? "text-red-400" : initialStock < 5 ? "text-orange-400" : ""
        }`}
      >
        <span>{initialStock}</span>
        <span className="text-[10px] font-normal text-muted-foreground">({variantCount})</span>
      </Link>
    );
  }

  const save = async () => {
    const newStock = parseInt(value, 10);
    if (isNaN(newStock) || newStock < 0) {
      setError(t("Admin.StockCell.invalidNumber"));
      return;
    }
    if (newStock === initialStock) {
      setEditing(false);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/stock`), {
        method: "PATCH",
        body: JSON.stringify({ stock: newStock, reason }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || t("Admin.StockCell.updateFailed"));
      }
      const data = await res.json().catch(() => ({}));
      const actualStock = typeof data.stock === "number" ? data.stock : newStock;
      setSaving(false);
      setEditing(false);
      onSaved(productId, actualStock);
    } catch (err: any) {
      setSaving(false);
      setError(err.message || t("Admin.StockCell.saveFailed"));
    }
  };

  const cancel = () => {
    setValue(String(initialStock));
    setError(null);
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="flex flex-col gap-1 items-end py-1">
        <span className="text-[10px] text-muted-foreground whitespace-nowrap font-sans">
          {t("Admin.StockCell.note")}
        </span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={0}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                save();
              }
              if (e.key === "Escape") cancel();
            }}
            className="w-16 px-2 py-0.5 rounded border border-primary bg-background text-sm text-right focus:outline-none"
            title={t("Admin.StockCell.qtyTitle")}
            autoFocus
          />
          <button
            onClick={save}
            disabled={saving}
            className="p-1 rounded text-primary hover:bg-primary/10 transition disabled:opacity-50"
            title={t("Admin.StockCell.saveTitle")}
          >
            <Check size={14} />
          </button>
          <button
            onClick={cancel}
            disabled={saving}
            className="p-1 rounded text-muted-foreground hover:bg-muted transition"
            title={t("Admin.Common.cancel")}
          >
            <X size={14} />
          </button>
        </div>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="text-xs px-1.5 py-0.5 rounded border border-border bg-background text-foreground focus:outline-none max-w-[130px]"
        >
          {REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {t(r.labelKey)}
            </option>
          ))}
        </select>
        {error && <span className="text-[10px] text-destructive">{error}</span>}
      </div>
    );
  }

  return (
    <button
      onClick={() => {
        setValue(String(initialStock));
        setReason(initialStock > 0 ? "stocktake_correction" : "manual_adjustment");
        setEditing(true);
      }}
      title={t("Admin.StockCell.editTitle")}
      className={`font-medium hover:underline cursor-text text-right w-full block ${
        initialStock === 0 ? "text-red-400" : initialStock < 5 ? "text-orange-400" : ""
      }`}
    >
      {saving ? "…" : initialStock}
    </button>
  );
}
