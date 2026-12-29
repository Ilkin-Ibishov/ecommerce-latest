import { useRef, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { Check, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { WRITE_OFF_REASONS, isCostRequired, readStockError } from "@/lib/stock-items-error";
import { toast } from "@/hooks/use-toast";
import { checkQuickStock } from "./stock-cell-checks";
import { OrdersLeftShortText, ordersLeftShortByProduct } from "@/components/admin/order-desk/OrdersLeftShort";

import { TONE_TEXT, stockTone } from "@/lib/design/tones";
const REASONS = [
  { value: "manual_adjustment", labelKey: "Admin.StockReasons.manual_adjustment" },
  { value: "damage_write_off", labelKey: "Admin.StockReasons.damage_write_off" },
];

export function StockCell({ productId, initialStock, reserved = 0, variantCount, readOnly = false, onSaved }: {
  productId: string;
  initialStock: number;
  reserved?: number | null;
  variantCount?: number;
  readOnly?: boolean;
  onSaved: (id: string, stock: number) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(initialStock));
  const [reason, setReason] = useState("manual_adjustment");
  const [writeOffReason, setWriteOffReason] = useState("");
  const [costMissing, setCostMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // #441: lowering stock below what open orders hold names those orders; saving the same value again confirms.
  const [leftShort, setLeftShort] = useState<{ value: string; orders: string[] } | null>(null);
  // Bumped by cancel and by every edit (number or reason), so a save whose order check returns after either does nothing.
  const attempt = useRef(0);

  const resolvedReserved = reserved ?? 0;
  const available = Math.max(0, initialStock - resolvedReserved);
  const reservedNote = resolvedReserved > 0 ? (
    <span
      title={t("Admin.StockCell.reservedTitle")
        .replace("{onHand}", String(initialStock))
        .replace("{reserved}", String(resolvedReserved))
        .replace("{available}", String(available))}
      className="text-[11px] font-normal text-muted-foreground whitespace-nowrap"
    >
      {t("Admin.StockCell.reservedSub").replace("{count}", String(resolvedReserved))}
    </span>
  ) : null;

  if (readOnly) {
    return (
      <div className="flex flex-col items-end">
        <span
          className={`font-medium text-right w-full inline-flex items-center justify-end gap-1 ${TONE_TEXT[stockTone(initialStock, initialStock < 5)]}`}
        >
          <span>{initialStock}</span>
          {variantCount !== undefined && variantCount > 1 && (
            <span className="text-[10px] font-normal text-muted-foreground">({variantCount})</span>
          )}
        </span>
        {reservedNote}
      </div>
    );
  }

  if (variantCount !== undefined && variantCount > 1) {
    return (
      <div className="flex flex-col items-end">
        <Link
          href={`/admin/products/${productId}/edit`}
          title={t("Admin.StockCell.total").replace("{count}", String(variantCount))}
          className={`font-medium hover:underline text-right w-full inline-flex items-center justify-end gap-1 ${TONE_TEXT[stockTone(initialStock, initialStock < 5)]}`}
        >
          <span>{initialStock}</span>
          <span className="text-[10px] font-normal text-muted-foreground">({variantCount})</span>
        </Link>
        {reservedNote}
      </div>
    );
  }

  const save = async () => {
    const check = checkQuickStock({ value, initialStock, reason, writeOffReason });
    if (check.kind === "error") {
      setError(t(check.messageKey));
      return;
    }
    if (check.kind === "unchanged") {
      setEditing(false);
      return;
    }
    // The check reads the on hand the database holds now, since the list may show an older figure.
    if (leftShort?.value !== value) {
      const mine = ++attempt.current;
      setSaving(true);
      const orders = await ordersLeftShortByProduct(productId, check.body.stock);
      setSaving(false);
      if (attempt.current !== mine) return;
      if (orders.length > 0) {
        setError(null);
        setLeftShort({ value, orders });
        return;
      }
    }

    setSaving(true);
    setError(null);
    setCostMissing(false);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/stock`), {
        method: "PATCH",
        body: JSON.stringify(check.body),
      });
      if (!res.ok) {
        const info = readStockError(await res.json().catch(() => ({})));
        // #321: stock in at no cost is refused; the owner enters the cost on the product page first.
        if (isCostRequired(info)) {
          setCostMissing(true);
          throw new Error(t("Admin.StockCost.requiredOne"));
        }
        throw new Error(info.error || t("Admin.StockCell.updateFailed"));
      }
      const data = await res.json().catch(() => ({}));
      const actualStock = typeof data.stock === "number" ? data.stock : check.body.stock;
      setSaving(false);
      setEditing(false);
      onSaved(productId, actualStock);
      toast({ title: t("Admin.StockCell.saved").replace("{count}", String(actualStock)) });
    } catch (err: unknown) {
      setSaving(false);
      setError(err instanceof Error && err.message ? err.message : t("Admin.StockCell.saveFailed"));
    }
  };

  const cancel = () => {
    attempt.current += 1;
    setValue(String(initialStock));
    setLeftShort(null);
    setError(null);
    setCostMissing(false);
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
            onChange={(e) => {
              attempt.current += 1;
              setValue(e.target.value);
            }}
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
            className="p-1 rounded text-brand hover:bg-primary/10 transition disabled:opacity-50"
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
          onChange={(e) => {
            attempt.current += 1;
            setReason(e.target.value);
          }}
          className="text-xs px-1.5 py-0.5 rounded border border-border bg-background text-foreground focus:outline-none max-w-[130px]"
        >
          {REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {t(r.labelKey)}
            </option>
          ))}
        </select>
        {reason === "damage_write_off" && (
          <select
            value={writeOffReason}
            onChange={(e) => {
              attempt.current += 1;
              setWriteOffReason(e.target.value);
            }}
            aria-label={t("Admin.WriteOffReasons.label")}
            required
            className="text-xs px-1.5 py-0.5 rounded border border-border bg-background text-foreground focus:outline-none max-w-[130px]"
          >
            <option value="">{t("Admin.WriteOffReasons.choose")}</option>
            {WRITE_OFF_REASONS.map((code) => (
              <option key={code} value={code}>
                {t(`Admin.WriteOffReasons.${code}`)}
              </option>
            ))}
          </select>
        )}
        {leftShort?.value === value && (
          <div role="status" className="text-[10px] text-warning max-w-[180px] text-right">
            <OrdersLeftShortText orderLabels={leftShort.orders} />
            <p>{t("Admin.OrderDesk.saveAgainToConfirm")}</p>
          </div>
        )}
        {error && (
          <span role="alert" className="text-[10px] text-destructive max-w-[180px] text-right">
            {error}{" "}
            {costMissing && (
              <Link href={`/admin/products/${productId}/edit`} className="underline">
                {t("Admin.StockCost.openProduct")}
              </Link>
            )}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end">
      <button
        onClick={() => {
          setValue(String(initialStock));
          setReason("manual_adjustment");
          setWriteOffReason("");
          setCostMissing(false);
          setLeftShort(null);
          setEditing(true);
        }}
        title={t("Admin.StockCell.editTitle")}
        className={`font-medium hover:underline cursor-text text-right w-full block ${TONE_TEXT[stockTone(initialStock, initialStock < 5)]}`}
      >
        {saving ? "…" : initialStock}
      </button>
      {reservedNote}
    </div>
  );
}
