import { useState, useEffect } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { VariantMovementHistoryModal } from "./VariantMovementHistoryModal";
import { BarcodeScannerDialog } from "./BarcodeScannerDialog";
import { BarcodeLabelPrintDialog, type PrintableLabelItem } from "./BarcodeLabelPrintDialog";
import { Plus, History, Layers, AlertCircle, Pencil, Camera, Sparkles, Printer } from "lucide-react";

interface VariantItem {
  id: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  on_hand: number;
  unit_of_measure: string;
  track_stock?: boolean;
  low_stock_threshold?: number | null;
  cost_price?: number;
  is_default: boolean;
  sort_order: number;
}

export function ProductVariantManager({
  productId,
  userRole,
}: {
  productId: string;
  userRole?: string;
}) {
  const { t } = useI18n();
  const { role: sessionRole, loading: roleLoading } = useAdminRole();
  // Fail closed when userRole prop is omitted until the session role confirms "admin"
  const effectiveRole = userRole ?? sessionRole ?? "staff";
  const isAdmin = effectiveRole === "admin";
  const showStaffNotice = effectiveRole === "staff" && (userRole !== undefined || !roleLoading);

  const [variants, setVariants] = useState<VariantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeHistoryVariant, setActiveHistoryVariant] = useState<VariantItem | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // New variant state
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [price, setPrice] = useState(0);
  const [initialQty, setInitialQty] = useState(0);
  const [uom, setUom] = useState("pcs");
  const [costPrice, setCostPrice] = useState("");
  const [costIsFree, setCostIsFree] = useState(false);
  const [trackStock, setTrackStock] = useState(true);
  const [lowThreshold, setLowThreshold] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline edit state (CAT-014)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSku, setEditSku] = useState("");
  const [editBarcode, setEditBarcode] = useState("");
  const [editPrice, setEditPrice] = useState(0);
  const [editCostPrice, setEditCostPrice] = useState(0);
  const [editCostIsFree, setEditCostIsFree] = useState(false);
  const [editTrackStock, setEditTrackStock] = useState(true);
  const [editLowThreshold, setEditLowThreshold] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [scanTarget, setScanTarget] = useState<"add" | "edit" | null>(null);
  const [printItems, setPrintItems] = useState<PrintableLabelItem[] | null>(null);

  const fetchVariants = async () => {
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`));
      if (!res?.ok) return;
      const json = await res.json();
      setVariants(json.variants || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVariants();
  }, [productId, effectiveRole]);

  const startEdit = (v: VariantItem) => {
    setEditingId(v.id);
    setEditSku(v.sku ?? "");
    setEditBarcode(v.barcode ?? "");
    setEditPrice(Number(v.price ?? 0));
    setEditCostPrice(Number(v.cost_price ?? 0));
    setEditCostIsFree(false);
    setEditTrackStock(v.track_stock !== false);
    setEditLowThreshold(v.low_stock_threshold != null ? String(v.low_stock_threshold) : "");
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent, variant: VariantItem) => {
    e.preventDefault();
    if (!isAdmin) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const parsedThreshold = editTrackStock && editLowThreshold.trim() !== ""
        ? Number(editLowThreshold)
        : null;
      const payload: Record<string, unknown> = {
        sku: editSku.trim() || null,
        barcode: editBarcode.trim() || null,
        price: Number(editPrice),
        cost_price: Number(editCostPrice),
        ...(Number(editCostPrice) === 0 && editCostIsFree ? { cost_is_free: true } : {}),
        low_stock_threshold: parsedThreshold !== null && Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : null,
      };
      if (editTrackStock !== (variant.track_stock !== false)) {
        payload.track_stock = editTrackStock;
      }
      const res = await adminFetch(apiUrl(`/admin/variants/${variant.id}`), {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        if (res.status === 409 && json.code === "variant_barcodes_store_barcode_key") {
          throw new Error(t("Admin.Barcode.duplicateBarcode"));
        }
        throw new Error(json.error || t("Admin.Variants.updateFailed"));
      }
      setEditingId(null);
      await fetchVariants();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : t("Admin.Variants.updateFailed"));
    } finally {
      setEditSaving(false);
    }
  };

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setError(null);
    try {
      const parsedThreshold = trackStock && lowThreshold.trim() !== "" ? Number(lowThreshold) : null;
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`), {
        method: "POST",
        body: JSON.stringify({
          sku: sku.trim() || null,
          barcode: barcode.trim() || null,
          price: Number(price),
          initial_quantity: Number(initialQty),
          unit_of_measure: uom.trim() || "pcs",
          cost_price: costPrice.trim() === "" ? undefined : Number(costPrice),
          ...(costIsFree ? { cost_is_free: true } : {}),
          track_stock: trackStock,
          low_stock_threshold: parsedThreshold !== null && Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : null,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        if (res.status === 409 && json.code === "variant_barcodes_store_barcode_key") {
          throw new Error(t("Admin.Barcode.duplicateBarcode"));
        }
        throw new Error(json.error || t("Admin.Variants.createFailed"));
      }
      setShowAddForm(false);
      setSku(""); setBarcode(""); setPrice(0); setInitialQty(0); setLowThreshold(""); setTrackStock(true);
      setCostPrice(""); setCostIsFree(false);
      await fetchVariants();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("Admin.Variants.createFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Layers className="text-brand" size={20} />
          <div>
            <h2 className="font-semibold">{t("Admin.Variants.title")}</h2>
            <p className="text-xs text-muted-foreground">{t("Admin.Variants.subtitle")}</p>
          </div>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            {variants.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const res = await adminJson<{ items: PrintableLabelItem[] }>(apiUrl("/admin/barcodes/labels"), {
                    method: "POST",
                    body: JSON.stringify({ product_ids: [productId] }),
                  }).catch(() => null);
                  if (res?.items) setPrintItems(res.items);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition"
              >
                <Printer size={14} /> {t("Admin.Barcode.printLabel")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-brand text-sm hover:bg-primary/20 transition"
            >
              <Plus size={14} /> {showAddForm ? t("Admin.Common.cancel") : t("Admin.Variants.add")}
            </button>
          </div>
        )}
      </div>

      {isAdmin && showAddForm && (
        <form onSubmit={handleCreateVariant} className="p-4 rounded-lg border border-border bg-muted/20 space-y-3">
          <h3 className="text-sm font-semibold">{t("Admin.Variants.newDetails")}</h3>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="variant-sku" className="text-xs text-muted-foreground">{t("Admin.Variants.sku")}</label>
              <input id="variant-sku" name="sku" value={sku} onChange={(e) => setSku(e.target.value)} placeholder={t("Admin.Variants.skuPlaceholder")} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-barcode" className="text-xs text-muted-foreground">{t("Admin.Variants.barcodeScan")}</label>
              <div className="flex gap-1">
                <input id="variant-barcode" name="barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder={t("Admin.Variants.barcodePlaceholder")} className="min-w-0 flex-1 px-2.5 py-1.5 text-sm rounded border border-border bg-background font-mono" />
                <button type="button" onClick={() => setScanTarget("add")} aria-label={t("Admin.Barcode.scanButton")} className="px-2 rounded border border-border bg-background hover:bg-muted">
                  <Camera size={14} />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await adminJson<{ barcode: string }>(apiUrl("/admin/barcodes/generate"), { method: "POST" }).catch(() => null);
                    if (res?.barcode) setBarcode(res.barcode);
                  }}
                  aria-label={t("Admin.Barcode.generateCode")}
                  title={t("Admin.Barcode.generateCode")}
                  className="px-2 rounded border border-border bg-background hover:bg-muted"
                >
                  <Sparkles size={14} />
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="variant-price" className="text-xs text-muted-foreground">{t("Admin.Variants.priceAzn")}</label>
              <input id="variant-price" name="price" type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" required />
            </div>
            <div>
              <label htmlFor="variant-initial-qty" className="text-xs text-muted-foreground">{t("Admin.Variants.initialStock")}</label>
              <input id="variant-initial-qty" name="initial_quantity" type="number" min={0} value={initialQty} onChange={(e) => setInitialQty(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-uom" className="text-xs text-muted-foreground">{t("Admin.Variants.uom")}</label>
              <input id="variant-uom" name="unit_of_measure" value={uom} onChange={(e) => setUom(e.target.value)} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-cost-price" className="text-xs text-muted-foreground">{t("Admin.Variants.costAdmin")}</label>
              <input id="variant-cost-price" name="cost_price" type="number" min={0} step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} required className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1 cursor-pointer">
                <input type="checkbox" name="cost_is_free" checked={costIsFree} onChange={(e) => setCostIsFree(e.target.checked)} className="rounded" />
                {t("Admin.Variants.costFree")}
              </label>
            </div>
            <div>
              <label htmlFor="variant-low-threshold" className="text-xs text-muted-foreground">{t("Admin.Variants.lowThreshold")}</label>
              <input id="variant-low-threshold" name="low_stock_threshold" type="number" min={0} value={lowThreshold} onChange={(e) => setLowThreshold(e.target.value)} disabled={!trackStock} placeholder={t("Admin.Variants.thresholdDefault")} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background disabled:opacity-50" />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground self-end pb-2 cursor-pointer">
              <input type="checkbox" checked={trackStock} onChange={(e) => setTrackStock(e.target.checked)} className="rounded" />
              {t("Admin.Variants.trackStock")}
            </label>
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
            {saving ? t("Admin.Common.saving") : t("Admin.Variants.create")}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">{t("Admin.Variants.loading")}</p>
      ) : variants.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">{t("Admin.Variants.none")}</p>
      ) : (
        <div className="space-y-2">
          {variants.map((v) => (
            <div key={v.id} className="p-3 rounded-lg border border-border bg-background/50 hover:bg-muted/20 transition space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${v.is_default ? "bg-primary/10 text-brand" : "bg-muted text-muted-foreground"}`}>
                    {v.is_default ? t("Admin.Variants.default") : t("Admin.Variants.variant")}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-medium">{v.sku || t("Admin.Variants.noSku")}</span>
                      {v.barcode && <span className="text-xs text-muted-foreground font-mono">[{v.barcode}]</span>}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {Number(v.price).toFixed(2)} AZN • {v.unit_of_measure}
                      {v.track_stock === false ? ` • ${t("Admin.Variants.untracked")}` : v.low_stock_threshold != null ? ` • ${t("Admin.Variants.threshold").replace("{value}", String(v.low_stock_threshold))}` : ""}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right mr-2">
                    <span className={`font-mono text-sm font-bold ${v.track_stock === false ? "text-muted-foreground" : v.on_hand <= 0 ? "text-destructive" : v.low_stock_threshold != null && v.on_hand <= v.low_stock_threshold ? "text-orange-400" : "text-emerald-500"}`}>
                      {t("Admin.Variants.onHand").replace("{count}", String(v.on_hand))}
                    </span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => editingId === v.id ? setEditingId(null) : startEdit(v)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
                    >
                      <Pencil size={12} /> {editingId === v.id ? t("Admin.Variants.close") : t("Admin.Common.edit")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveHistoryVariant(v)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
                    title={t("Admin.Variants.auditTitle")}
                  >
                    <History size={13} /> {t("Admin.Variants.audit")}
                  </button>
                </div>
              </div>

              {isAdmin && editingId === v.id && (
                <form onSubmit={(e) => handleSaveEdit(e, v)} className="pt-3 border-t border-border/60 space-y-3">
                  {editError && <p role="alert" className="text-xs text-destructive">{editError}</p>}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor={`edit-sku-${v.id}`} className="text-xs text-muted-foreground">{t("Admin.Variants.sku")}</label>
                      <input id={`edit-sku-${v.id}`} value={editSku} onChange={(e) => setEditSku(e.target.value)} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                    </div>
                    <div>
                      <label htmlFor={`edit-barcode-${v.id}`} className="text-xs text-muted-foreground">{t("Admin.Variants.barcode")}</label>
                      <div className="flex gap-1">
                        <input id={`edit-barcode-${v.id}`} value={editBarcode} onChange={(e) => setEditBarcode(e.target.value)} className="min-w-0 flex-1 px-2.5 py-1.5 text-sm rounded border border-border bg-background font-mono" />
                        <button type="button" onClick={() => setScanTarget("edit")} aria-label={t("Admin.Barcode.scanButton")} className="px-2 rounded border border-border bg-background hover:bg-muted">
                          <Camera size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await adminJson<{ barcode: string }>(apiUrl("/admin/barcodes/generate"), { method: "POST" }).catch(() => null);
                            if (res?.barcode) setEditBarcode(res.barcode);
                          }}
                          aria-label={t("Admin.Barcode.generateCode")}
                          title={t("Admin.Barcode.generateCode")}
                          className="px-2 rounded border border-border bg-background hover:bg-muted"
                        >
                          <Sparkles size={14} />
                        </button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor={`edit-price-${v.id}`} className="text-xs text-muted-foreground">{t("Admin.Variants.priceAzn")}</label>
                      <input id={`edit-price-${v.id}`} type="number" min={0} step="0.01" value={editPrice} onChange={(e) => setEditPrice(Number(e.target.value))} required className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                    </div>
                    <div>
                      <label htmlFor={`edit-cost-${v.id}`} className="text-xs text-muted-foreground">{t("Admin.Variants.cost")}</label>
                      <input id={`edit-cost-${v.id}`} type="number" min={0} step="0.01" value={editCostPrice} onChange={(e) => setEditCostPrice(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                      {Number(editCostPrice) === 0 && (
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1 cursor-pointer">
                          <input type="checkbox" checked={editCostIsFree} onChange={(e) => setEditCostIsFree(e.target.checked)} className="rounded" />
                          {t("Admin.Variants.costFree")}
                        </label>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`edit-threshold-${v.id}`} className="text-xs text-muted-foreground">{t("Admin.Variants.lowThreshold")}</label>
                      <input id={`edit-threshold-${v.id}`} type="number" min={0} value={editLowThreshold} onChange={(e) => setEditLowThreshold(e.target.value)} disabled={!editTrackStock} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background disabled:opacity-50" />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground self-end pb-2 cursor-pointer">
                      <input type="checkbox" checked={editTrackStock} onChange={(e) => setEditTrackStock(e.target.checked)} className="rounded" />
                      {t("Admin.Variants.trackStock")}
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="submit" disabled={editSaving} className="px-3 py-1.5 rounded bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50">
                      {editSaving ? t("Admin.Common.saving") : t("Admin.Variants.saveVariant")}
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1.5 rounded bg-muted text-muted-foreground text-xs hover:bg-muted/80">
                      {t("Admin.Common.cancel")}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}

      {showStaffNotice && (
        <div className="flex items-center gap-2 text-xs text-amber-500/90 pt-1">
          <AlertCircle size={14} />
          <span>{t("Admin.Variants.staffNotice")}</span>
        </div>
      )}

      {activeHistoryVariant && (
        <VariantMovementHistoryModal
          variantId={activeHistoryVariant.id}
          variantLabel={t("Admin.Variants.historyLabel").replace("{name}", activeHistoryVariant.sku || activeHistoryVariant.id).replace("{price}", String(activeHistoryVariant.price))}
          onClose={() => setActiveHistoryVariant(null)}
        />
      )}

      <BarcodeScannerDialog
        open={scanTarget !== null}
        onOpenChange={(open) => { if (!open) setScanTarget(null); }}
        onDetected={(code) => {
          if (scanTarget === "add") setBarcode(code);
          else if (scanTarget === "edit") setEditBarcode(code);
        }}
      />

      <BarcodeLabelPrintDialog
        open={printItems !== null}
        onOpenChange={(open) => { if (!open) setPrintItems(null); }}
        items={printItems ?? []}
        onBarcodeGenerated={() => { void fetchVariants(); }}
      />
    </div>
  );
}
