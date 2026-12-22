import { useState, useRef } from "react";
import { Barcode, Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { scanBarcode } from "@/lib/barcode-scan";
import { BarcodeVariantPicker } from "@/components/admin/BarcodeVariantPicker";
import type { BarcodeScanMatch } from "@workspace/api-client-react";

interface ReceiptScannerBarProps {
  /** #541: the cost a holder of money.view reads back; anyone else types the invoice cost blind. */
  seesCost: boolean;
  disabled?: boolean;
  onAddLine: (variantId: string, quantity: number, unitCost?: number) => Promise<void>;
}

export function ReceiptScannerBar({ seesCost, disabled, onAddLine }: ReceiptScannerBarProps) {
  const { t } = useI18n();
  const [barcode, setBarcode] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState("");
  const [loading, setLoading] = useState(false);
  const [candidates, setCandidates] = useState<BarcodeScanMatch[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || submittingRef.current) return;
    const cleanBarcode = barcode.trim();
    if (!cleanBarcode) return;

    setLoading(true);
    setErrorMsg(null);
    try {
      const matches = await scanBarcode(cleanBarcode);
      if (matches.length === 0) {
        setErrorMsg(t("Admin.Receipts.barcodeNotFound").replace("{code}", cleanBarcode));
      } else if (matches.length === 1 && !matches[0].byName) {
        await addMatchedVariant(matches[0]);
      } else {
        setCandidates(matches);
      }
    } catch {
      setErrorMsg(t("Admin.Receipts.lookupFailed"));
    } finally {
      setLoading(false);
    }
  };

  const addMatchedVariant = async (match: BarcodeScanMatch) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoading(true);
    const qty = Math.max(1, parseFloat(quantity) || 1);
    const packMultiplier = match.variant.pack_quantity || 1;
    const totalQty = qty * packMultiplier;
    const trimmedCost = unitCost.trim();
    const parsedCost = trimmedCost !== "" ? Number(trimmedCost) : undefined;
    const cost =
      parsedCost !== undefined && Number.isFinite(parsedCost) && parsedCost >= 0
        ? parsedCost
        : undefined;

    try {
      await onAddLine(match.variant.id, totalQty, cost);
      setBarcode("");
      setQuantity("1");
      setUnitCost("");
      setCandidates(null);
      inputRef.current?.focus();
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <form onSubmit={handleScanSubmit} className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Barcode size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            disabled={disabled || loading}
            value={barcode}
            onChange={(e) => { setBarcode(e.target.value); setErrorMsg(null); }}
            placeholder={t("Admin.Receipts.scanBarcode")}
            aria-label={t("Admin.Receipts.scanBarcode")}
            className="w-full pl-9 pr-3 py-2 text-sm bg-background border border-border rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            autoFocus
          />
        </div>

        <div className="w-24">
          <input
            type="number"
            min="1"
            step="1"
            disabled={disabled || loading}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            title={t("Admin.Receipts.quantity")}
            aria-label={t("Admin.Receipts.quantity")}
            className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg text-center focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        {/* A seller types the invoice cost too, but never reads it back (S3). */}
        <div className="min-w-40 flex-1 sm:w-40 sm:flex-none">
          <input
            type="number"
            step="0.01"
            min="0"
            disabled={disabled || loading}
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            placeholder={t(seesCost ? "Admin.Receipts.unitCost" : "Admin.Receipts.invoiceCost")}
            aria-label={t(seesCost ? "Admin.Receipts.unitCost" : "Admin.Receipts.invoiceCost")}
            className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg text-right font-mono focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <button
          type="submit"
          disabled={disabled || loading || !barcode.trim()}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition inline-flex items-center gap-1.5 shrink-0"
        >
          <Plus size={16} />
          {t("Admin.Receipts.addLine")}
        </button>
      </form>

      {errorMsg && (
        <p className="text-xs text-destructive">{errorMsg}</p>
      )}

      {candidates && candidates.length > 0 && (
        <BarcodeVariantPicker
          barcode={barcode}
          matches={candidates}
          onSelect={addMatchedVariant}
          onCancel={() => setCandidates(null)}
        />
      )}
    </div>
  );
}
