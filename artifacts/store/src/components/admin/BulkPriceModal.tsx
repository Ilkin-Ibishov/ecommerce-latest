import { useState, useEffect, useRef, useId } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

interface BulkPriceProduct {
  id: string;
  price: number;
  original_price?: number | null;
  title?: string;
}

interface FailedPriceUpdate {
  id: string;
  error: string;
}

function computeTargetPrice(product: BulkPriceProduct, mode: "percentage" | "fixed", numValue: number) {
  if (mode === "percentage") {
    const basePrice =
      product.original_price != null && product.original_price > 0
        ? product.original_price
        : product.price;
    const roundedPrice = Math.round(basePrice * (1 - numValue / 100) * 100) / 100;
    return {
      price: roundedPrice,
      original_price: basePrice,
      is_on_sale: true as const,
      payload: { price: roundedPrice, original_price: basePrice, is_on_sale: true },
    };
  }
  const roundedPrice = Math.round(numValue * 100) / 100;
  return {
    price: roundedPrice,
    original_price: product.original_price ?? null,
    is_on_sale: false as const,
    payload: { price: roundedPrice },
  };
}

// ── Bulk Price Update Modal ────────────────────────────────────────────────
export function BulkPriceModal({ open, onClose, selectedProducts, onComplete }: {
  open: boolean;
  onClose: () => void;
  selectedProducts: BulkPriceProduct[];
  onComplete: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const errorId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const wasOpenRef = useRef(false);
  const anySucceededRef = useRef(false);
  const [mode, setMode] = useState<"percentage" | "fixed">("percentage");
  const [value, setValue] = useState("");
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [targetProducts, setTargetProducts] = useState<BulkPriceProduct[]>(selectedProducts);
  const [attemptTotal, setAttemptTotal] = useState(selectedProducts.length);
  const [failures, setFailures] = useState<FailedPriceUpdate[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !wasOpenRef.current) {
      setTargetProducts(selectedProducts);
      setAttemptTotal(selectedProducts.length);
      setFailures([]);
      setValidationError(null);
      setProgress(0);
      anySucceededRef.current = false;
    }
    wasOpenRef.current = open;
    if (!dialog) return;
    if (open) {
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
  }, [open, selectedProducts]);

  if (!open) return null;

  const handleClose = () => {
    if (processing) return;
    setFailures([]);
    setValidationError(null);
    if (anySucceededRef.current) {
      anySucceededRef.current = false;
      onComplete();
    }
    onClose();
  };

  const trimmedValue = value.trim();
  const parsedValue = Number(trimmedValue);
  const isPreviewReady =
    trimmedValue.length > 0 &&
    Number.isFinite(parsedValue) &&
    (mode === "percentage"
      ? parsedValue > 0 && parsedValue < 100
      : parsedValue > 0 && parsedValue <= 9999999);

  const handleConfirm = async () => {
    const trimmed = value.trim();
    const numValue = Number(trimmed);
    if (!trimmed || !Number.isFinite(numValue) || numValue < 0) {
      setValidationError("Enter a valid non-negative number.");
      return;
    }
    if (mode === "percentage" && (numValue <= 0 || numValue >= 100)) {
      setValidationError("Discount percentage must be greater than 0 and less than 100.");
      return;
    }
    if (mode === "fixed" && numValue <= 0) {
      setValidationError("Price must be greater than 0.");
      return;
    }
    if (mode === "fixed" && numValue > 9999999) {
      setValidationError("Price must not exceed 9,999,999.");
      return;
    }
    const computed = targetProducts.map((product) => ({
      product,
      result: computeTargetPrice(product, mode, numValue),
    }));
    if (computed.some((c) => c.result.price <= 0)) {
      setValidationError("Resulting price must be greater than 0.");
      return;
    }
    setValidationError(null);
    setProcessing(true);
    setProgress(0);
    setFailures([]);

    const batch = targetProducts;
    setAttemptTotal(batch.length);
    const failedItems: FailedPriceUpdate[] = [];
    const failedTargets: BulkPriceProduct[] = [];
    let succeededCount = 0;

    for (let i = 0; i < batch.length; i++) {
      const product = batch[i];
      const { payload } = computed[i].result;
      try {
        const res = await adminFetch(apiUrl(`/admin/products/${product.id}/price`), {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          failedItems.push({
            id: product.id,
            error: data.error ?? `Request failed (${res.status})`,
          });
          failedTargets.push(product);
        } else {
          succeededCount++;
        }
      } catch (err) {
        failedItems.push({
          id: product.id,
          error: err instanceof Error ? err.message : "Network error",
        });
        failedTargets.push(product);
      }
      setProgress(i + 1);
    }

    setProcessing(false);

    if (failedItems.length > 0) {
      if (succeededCount > 0) {
        anySucceededRef.current = true;
      }
      setTargetProducts(failedTargets);
      setFailures(failedItems);
      return;
    }

    setValue("");
    anySucceededRef.current = false;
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
        {t("Admin.BulkPriceModal.description").replace("{count}", String(targetProducts.length))}
      </p>

      <div className="mt-4 space-y-3">
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="radio" name="priceMode" checked={mode === "percentage"} onChange={() => { setMode("percentage"); setValidationError(null); }} disabled={processing} />
          {t("Admin.BulkPriceModal.percentageDiscount")}
        </label>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="radio" name="priceMode" checked={mode === "fixed"} onChange={() => { setMode("fixed"); setValidationError(null); }} disabled={processing} />
          {t("Admin.BulkPriceModal.fixedPrice")}
        </label>

        <input
          type="number"
          min={0}
          step="0.01"
          value={value}
          autoFocus
          aria-invalid={validationError ? "true" : "false"}
          aria-describedby={validationError ? errorId : undefined}
          onChange={(e) => { setValue(e.target.value); setValidationError(null); }}
          placeholder={mode === "percentage" ? t("Admin.BulkPriceModal.discountPercent") : t("Admin.BulkPriceModal.newPrice")}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          disabled={processing}
        />

        {validationError && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {validationError}
          </p>
        )}

        {isPreviewReady && !processing && targetProducts.length > 0 && (
          <div data-testid="bulk-price-preview" className="rounded-lg border border-border bg-muted/30 p-2.5 text-xs space-y-1">
            <p className="font-medium text-muted-foreground">{t("Admin.BulkPriceModal.pricePreview")}</p>
            <ul className="space-y-1 max-h-28 overflow-y-auto">
              {targetProducts.map((product) => {
                const preview = computeTargetPrice(product, mode, parsedValue);
                return (
                  <li key={product.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-muted-foreground">{product.title ?? product.id}</span>
                    <span className="font-mono shrink-0">
                      <span className="line-through text-muted-foreground mr-1.5">{product.price.toFixed(2)}</span>
                      <span className="font-semibold text-foreground">{preview.price.toFixed(2)} AZN</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {processing && (
          <div className="space-y-1">
            <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
              <div className="bg-primary h-full transition-all" style={{ width: `${(progress / targetProducts.length) * 100}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">{t("Admin.BulkPriceModal.progress").replace("{progress}", String(progress)).replace("{total}", String(targetProducts.length))}</p>
          </div>
        )}

        {failures.length > 0 && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
            <p className="font-medium">
              {failures.length} / {attemptTotal} failed:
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
