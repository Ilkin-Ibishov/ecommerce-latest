import { useState, useEffect, useRef, useId } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

interface FailedPriceUpdate {
  id: string;
  error: string;
}

// ── Bulk Price Update Modal ────────────────────────────────────────────────
export function BulkPriceModal({ open, onClose, selectedProducts, onComplete }: {
  open: boolean;
  onClose: () => void;
  selectedProducts: { id: string; price: number }[];
  onComplete: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const [mode, setMode] = useState<"percentage" | "fixed">("percentage");
  const [value, setValue] = useState("");
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failures, setFailures] = useState<FailedPriceUpdate[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setFailures([]);
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    if (processing) return;
    setFailures([]);
    onClose();
  };

  const handleConfirm = async () => {
    const numValue = parseFloat(value);
    if (isNaN(numValue) || numValue < 0) return;
    setProcessing(true);
    setProgress(0);
    setFailures([]);

    const failedItems: FailedPriceUpdate[] = [];
    let succeededCount = 0;

    for (let i = 0; i < selectedProducts.length; i++) {
      const product = selectedProducts[i];
      const newPrice = mode === "percentage"
        ? product.price * (1 - numValue / 100)
        : numValue;
      const roundedPrice = Math.max(0, Math.round(newPrice * 100) / 100);
      try {
        const res = await adminFetch(apiUrl(`/admin/products/${product.id}/price`), {
          method: "PATCH",
          body: JSON.stringify({ price: roundedPrice }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          failedItems.push({
            id: product.id,
            error: data.error ?? `Request failed (${res.status})`,
          });
        } else {
          succeededCount++;
        }
      } catch (err) {
        failedItems.push({
          id: product.id,
          error: err instanceof Error ? err.message : "Network error",
        });
      }
      setProgress(i + 1);
    }

    setProcessing(false);

    if (failedItems.length > 0) {
      setFailures(failedItems);
      if (succeededCount > 0) {
        onComplete();
      }
      return;
    }

    setValue("");
    onComplete();
    onClose();
  };

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutsideDialog(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutsideDialog(e)) {
          handleClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="fixed inset-0 m-auto bg-card text-foreground border border-border rounded-xl p-6 max-w-sm w-[calc(100%-2rem)] shadow-xl backdrop:bg-black/50 overscroll-contain"
    >
      <h1 id={titleId} className="font-semibold text-lg">{t("Admin.BulkPriceModal.title")}</h1>
      <p className="text-sm text-muted-foreground mt-1">
        {t("Admin.BulkPriceModal.description").replace("{count}", String(selectedProducts.length))}
      </p>

      <div className="mt-4 space-y-3">
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="radio" name="priceMode" checked={mode === "percentage"} onChange={() => setMode("percentage")} disabled={processing} />
          {t("Admin.BulkPriceModal.percentageDiscount")}
        </label>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="radio" name="priceMode" checked={mode === "fixed"} onChange={() => setMode("fixed")} disabled={processing} />
          {t("Admin.BulkPriceModal.fixedPrice")}
        </label>

        <input
          type="number"
          min={0}
          step="0.01"
          value={value}
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          placeholder={mode === "percentage" ? t("Admin.BulkPriceModal.discountPercent") : t("Admin.BulkPriceModal.newPrice")}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          disabled={processing}
        />

        {processing && (
          <div className="space-y-1">
            <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
              <div className="bg-primary h-full transition-all" style={{ width: `${(progress / selectedProducts.length) * 100}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">{t("Admin.BulkPriceModal.progress").replace("{progress}", String(progress)).replace("{total}", String(selectedProducts.length))}</p>
          </div>
        )}

        {failures.length > 0 && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
            <p className="font-medium">
              {failures.length} / {selectedProducts.length} failed:
            </p>
            <ul className="list-disc pl-4 space-y-0.5 max-h-28 overflow-y-auto">
              {failures.map((f) => (
                <li key={f.id}>
                  <span className="font-mono">{f.id}</span>: {f.error}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex justify-end gap-3 mt-6">
        <button type="button" onClick={handleClose} disabled={processing}
          className="px-4 py-2 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition disabled:opacity-50">
          {t("Admin.Common.cancel")}
        </button>
        <button type="button" onClick={handleConfirm} disabled={processing || !value}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
          {processing ? t("Admin.BulkPriceModal.updating") : t("Admin.BulkPriceModal.apply")}
        </button>
      </div>
    </dialog>
  );
}
