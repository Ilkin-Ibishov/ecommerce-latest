import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Camera, Loader2, Printer, Search, Sparkles } from "lucide-react";
import type { AdminBarcodeLookupResponse } from "@workspace/api-client-react";
import { Panel } from "@/components/ui/panel";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { BarcodeScannerDialog } from "@/components/admin/BarcodeScannerDialog";
import {
  BarcodeLabelPrintDialog,
  type PrintableLabelItem,
} from "@/components/admin/BarcodeLabelPrintDialog";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

interface ProductBarcodePanelProps {
  productId?: string;
  barcode: string;
  barcodeSource: "manufacturer" | "internal";
  error?: string;
  productTitle: string;
  productPrice: number;
  productSku: string;
  hasUserEdits: boolean;
  onBarcodeChange: (barcode: string, source?: "manufacturer" | "internal") => void;
  onCatalogMatch: (productId: string) => void;
  onExternalPrefill: (match: NonNullable<AdminBarcodeLookupResponse["external"]>) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  openfoodfacts: "Open Food Facts",
  openproductsfacts: "Open Products Facts",
  openbeautyfacts: "Open Beauty Facts",
  upcitemdb: "UPCitemdb",
};

export function ProductBarcodePanel({
  productId,
  barcode,
  barcodeSource,
  error,
  productTitle,
  productPrice,
  productSku,
  hasUserEdits,
  onBarcodeChange,
  onCatalogMatch,
  onExternalPrefill,
}: ProductBarcodePanelProps) {
  const { t } = useI18n();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [lookupState, setLookupState] = useState<
    | { kind: "catalog"; productId: string; title: string; barcode: string }
    | { kind: "external"; source: string }
    | { kind: "not_found" }
    | { kind: "error"; message: string }
    | null
  >(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printItems, setPrintItems] = useState<PrintableLabelItem[]>([]);
  const [loadingPrint, setLoadingPrint] = useState(false);
  const initQueryDone = useRef(false);

  const runLookup = useCallback(async (rawCode: string, allowAutoNavigate: boolean) => {
    const code = rawCode.trim();
    if (!code) return;
    setLookingUp(true);
    setLookupState(null);
    try {
      const data = await adminJson<AdminBarcodeLookupResponse>(
        apiUrl(`/admin/barcodes/lookup?code=${encodeURIComponent(code)}`),
      );
      if (data.status === "found_in_catalog" && data.catalog) {
        if (data.catalog.product_id === productId) {
          setLookupState(null);
          return;
        }
        if (allowAutoNavigate && !hasUserEdits && !productId) {
          onCatalogMatch(data.catalog.product_id);
          return;
        }
        setLookupState({
          kind: "catalog",
          productId: data.catalog.product_id,
          title: data.catalog.title,
          barcode: data.catalog.barcode,
        });
      } else if (data.status === "external_match" && data.external) {
        onExternalPrefill(data.external);
        setLookupState({ kind: "external", source: SOURCE_LABELS[data.external.source] ?? data.external.source });
      } else {
        setLookupState({ kind: "not_found" });
      }
    } catch (err) {
      setLookupState({
        kind: "error",
        message: err instanceof Error ? err.message : t("Admin.Common.error"),
      });
    } finally {
      setLookingUp(false);
    }
  }, [hasUserEdits, onCatalogMatch, onExternalPrefill, productId, t]);

  useEffect(() => {
    if (productId || initQueryDone.current || typeof window === "undefined") return;
    initQueryDone.current = true;
    const prefillCode = new URLSearchParams(window.location.search).get("barcode")?.trim();
    if (prefillCode) {
      onBarcodeChange(prefillCode, /^2\d{12}$/.test(prefillCode) ? "internal" : "manufacturer");
      void runLookup(prefillCode, true);
    }
  }, [onBarcodeChange, productId, runLookup]);

  const handleGenerate = async () => {
    setGenerating(true);
    setLookupState(null);
    try {
      const data = await adminJson<{ barcode: string }>(apiUrl("/admin/barcodes/generate"), {
        method: "POST",
      });
      onBarcodeChange(data.barcode, "internal");
    } catch (err) {
      setLookupState({
        kind: "error",
        message: err instanceof Error ? err.message : t("Admin.Common.error"),
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleOpenPrint = async () => {
    if (productId) {
      setLoadingPrint(true);
      try {
        const res = await adminJson<{ items: PrintableLabelItem[] }>(apiUrl("/admin/barcodes/labels"), {
          method: "POST",
          body: JSON.stringify({ product_ids: [productId] }),
        });
        setPrintItems(res.items);
        setPrintOpen(true);
      } catch (err) {
        setLookupState({
          kind: "error",
          message: err instanceof Error ? err.message : t("Admin.Common.error"),
        });
      } finally {
        setLoadingPrint(false);
      }
      return;
    }

    setPrintItems([{
      product_id: "draft",
      variant_id: "draft",
      title: productTitle || t("Admin.ProductForm.newProduct"),
      sku: productSku || null,
      barcode: barcode.trim() || null,
      price: Number.isFinite(productPrice) && productPrice > 0 ? productPrice : 0,
    }]);
    setPrintOpen(true);
  };

  return (
    <Panel
      title={t("Admin.Barcode.panelTitle")}
      description={t("Admin.Barcode.panelHint")}
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Field
              label={t("Admin.Variants.barcode")}
              error={error}
              hint={barcodeSource === "internal" && barcode.trim() ? t("Admin.Barcode.internalBadge") : undefined}
            >
              <Input
                value={barcode}
                onChange={(e) => {
                  const val = e.target.value;
                  onBarcodeChange(val, /^2\d{12}$/.test(val.trim()) ? "internal" : "manufacturer");
                  setLookupState(null);
                }}
                placeholder={t("Admin.Variants.barcodePlaceholder")}
                className="font-mono"
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className={dButtonVariants()}
            >
              <Camera className="h-4 w-4" aria-hidden />
              {t("Admin.Barcode.scanButton")}
            </button>
            <button
              type="button"
              disabled={!barcode.trim() || lookingUp}
              onClick={() => void runLookup(barcode, false)}
              className={dButtonVariants({ variant: "outline" })}
            >
              {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" aria-hidden />}
              {t("Admin.Barcode.lookupButton")}
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerate}
              className={dButtonVariants({ variant: "outline" })}
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {t("Admin.Barcode.generateCode")}
            </button>
            {(productId || barcode.trim()) && (
              <button
                type="button"
                disabled={loadingPrint}
                onClick={() => void handleOpenPrint()}
                className={dButtonVariants({ variant: "outline" })}
              >
                <Printer className="h-4 w-4" aria-hidden />
                {t("Admin.Barcode.printLabel")}
              </button>
            )}
          </div>
        </div>

        {lookupState?.kind === "catalog" && (
          <Notice
            tone="warning"
            action={
              <Link
                href={`/admin/products/${lookupState.productId}/edit`}
                className={dButtonVariants({ variant: "outline", size: "sm" })}
              >
                {t("Admin.Barcode.openExistingProduct")}
              </Link>
            }
          >
            {t("Admin.Barcode.foundInCatalog")
              .replace("{title}", lookupState.title)
              .replace("{code}", lookupState.barcode)}
          </Notice>
        )}

        {lookupState?.kind === "external" && (
          <Notice tone="info">
            {t("Admin.Barcode.prefilledFromExternal").replace("{source}", lookupState.source)}
          </Notice>
        )}

        {lookupState?.kind === "not_found" && (
          <Notice tone="info">{t("Admin.Barcode.notFoundManual")}</Notice>
        )}

        {lookupState?.kind === "error" && (
          <Notice tone="danger">{lookupState.message}</Notice>
        )}
      </div>

      <BarcodeScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={(code) => {
          onBarcodeChange(code, /^2\d{12}$/.test(code) ? "internal" : "manufacturer");
          void runLookup(code, true);
        }}
      />

      <BarcodeLabelPrintDialog
        open={printOpen}
        onOpenChange={setPrintOpen}
        items={printItems}
        onBarcodeGenerated={(_variantId, code) => {
          onBarcodeChange(code, "internal");
        }}
      />
    </Panel>
  );
}
