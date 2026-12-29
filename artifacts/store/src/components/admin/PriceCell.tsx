import { useEffect, useState, useRef } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { toast } from "@/hooks/use-toast";
import { formatAzn } from "@/lib/format-money";

interface PriceCellProps {
  productId: string;
  initialPrice: number;
  onSaved: (id: string, price: number) => void;
  /** #541: PATCH /admin/products/:id/price needs products.manage; without it the price only shows. */
  readOnly?: boolean;
}

export function PriceCell({ productId, initialPrice, onSaved, readOnly = false }: PriceCellProps) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(initialPrice));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 3000);
    return () => clearTimeout(timer);
  }, [status]);

  const save = async () => {
    if (savingRef.current) return;
    const trimmed = value.trim();
    const newPrice = Number(trimmed);
    if (!trimmed || !Number.isFinite(newPrice) || newPrice <= 0 || newPrice > 9999999) {
      setValue(String(initialPrice));
      setEditing(false);
      setStatus(null);
      setError(t("Admin.StockCell.priceInvalid"));
      return;
    }
    if (newPrice === initialPrice) {
      setValue(String(initialPrice));
      setEditing(false);
      setError(null);
      setStatus(t("Admin.StockCell.priceUnchanged"));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setStatus(null);
    let logged = false;
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/price`), {
        method: "PATCH",
        body: JSON.stringify({ price: newPrice }),
      });
      if (!res.ok) {
        console.error("PriceCell update failed", { productId, status: res.status });
        logged = true;
        throw new Error(t("Admin.StockCell.priceFailed"));
      }
      setEditing(false);
      onSaved(productId, newPrice);
      toast({ title: t("Admin.StockCell.priceSaved").replace("{price}", formatAzn(newPrice)) });
    } catch (err) {
      if (!logged) {
        console.error("PriceCell update failed", err);
      }
      setValue(String(initialPrice));
      setEditing(false);
      setError(t("Admin.StockCell.priceFailed"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="flex flex-col items-end gap-1">
        <input
          type="number"
          min={0}
          step="0.01"
          value={value}
          aria-invalid={error ? "true" : "false"}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              save();
            }
            if (e.key === "Escape") {
              setValue(String(initialPrice));
              setError(null);
              setEditing(false);
            }
          }}
          className="w-20 px-2 py-1 rounded border border-primary bg-background text-sm text-right focus:outline-none"
          autoFocus
        />
      </div>
    );
  }

  if (readOnly) return <span className="font-medium">{initialPrice.toFixed(2)}</span>;

  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        onClick={() => {
          setValue(String(initialPrice));
          setError(null);
          setStatus(null);
          setEditing(true);
        }}
        title={t("Admin.StockCell.priceTitle")}
        className="font-medium hover:underline cursor-text text-right w-full block"
      >
        {saving ? "…" : `${initialPrice.toFixed(2)}`}
      </button>
      {error && (
        <span role="alert" className="text-[11px] text-destructive mt-0.5 text-right">
          {error}
        </span>
      )}
      {!error && status && (
        <span role="status" className="text-[11px] text-muted-foreground mt-0.5 text-right">
          {status}
        </span>
      )}
    </div>
  );
}
