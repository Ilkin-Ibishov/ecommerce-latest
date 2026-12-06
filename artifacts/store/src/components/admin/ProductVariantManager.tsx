import { useState, useEffect } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { VariantMovementHistoryModal } from "./VariantMovementHistoryModal";
import { Plus, History, Layers, AlertCircle, Pencil } from "lucide-react";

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
  const [costPrice, setCostPrice] = useState(0);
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
  const [editTrackStock, setEditTrackStock] = useState(true);
  const [editLowThreshold, setEditLowThreshold] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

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
        throw new Error(json.error || "Failed to update variant");
      }
      setEditingId(null);
      await fetchVariants();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : "Failed to update variant");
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
          cost_price: Number(costPrice),
          track_stock: trackStock,
          low_stock_threshold: parsedThreshold !== null && Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : null,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Failed to create variant");
      }
      setShowAddForm(false);
      setSku(""); setBarcode(""); setPrice(0); setInitialQty(0); setLowThreshold(""); setTrackStock(true);
      await fetchVariants();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create variant");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Layers className="text-primary" size={20} />
          <div>
            <h2 className="font-semibold">Product Variants & Stock</h2>
            <p className="text-xs text-muted-foreground">Variants are the sellable unit of inventory. Stock is append-only.</p>
          </div>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-sm hover:bg-primary/20 transition"
          >
            <Plus size={14} /> {showAddForm ? "Cancel" : "Add Variant"}
          </button>
        )}
      </div>

      {isAdmin && showAddForm && (
        <form onSubmit={handleCreateVariant} className="p-4 rounded-lg border border-border bg-muted/20 space-y-3">
          <h3 className="text-sm font-semibold">New Variant Details</h3>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="variant-sku" className="text-xs text-muted-foreground">SKU</label>
              <input id="variant-sku" name="sku" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g. TSH-RED-L" className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-barcode" className="text-xs text-muted-foreground">Barcode (Scan)</label>
              <input id="variant-barcode" name="barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="e.g. 4006381333931" className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-price" className="text-xs text-muted-foreground">Price (AZN)</label>
              <input id="variant-price" name="price" type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" required />
            </div>
            <div>
              <label htmlFor="variant-initial-qty" className="text-xs text-muted-foreground">Initial Stock (Opening Balance)</label>
              <input id="variant-initial-qty" name="initial_quantity" type="number" min={0} value={initialQty} onChange={(e) => setInitialQty(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-uom" className="text-xs text-muted-foreground">Unit of Measure</label>
              <input id="variant-uom" name="unit_of_measure" value={uom} onChange={(e) => setUom(e.target.value)} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-cost-price" className="text-xs text-muted-foreground">Cost Price (Admin Only)</label>
              <input id="variant-cost-price" name="cost_price" type="number" min={0} step="0.01" value={costPrice} onChange={(e) => setCostPrice(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
            </div>
            <div>
              <label htmlFor="variant-low-threshold" className="text-xs text-muted-foreground">Low Stock Threshold</label>
              <input id="variant-low-threshold" name="low_stock_threshold" type="number" min={0} value={lowThreshold} onChange={(e) => setLowThreshold(e.target.value)} disabled={!trackStock} placeholder="Default (5)" className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background disabled:opacity-50" />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground self-end pb-2 cursor-pointer">
              <input type="checkbox" checked={trackStock} onChange={(e) => setTrackStock(e.target.checked)} className="rounded" />
              Track stock
            </label>
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
            {saving ? "Saving..." : "Create Variant"}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading variants...</p>
      ) : variants.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">No variants created yet.</p>
      ) : (
        <div className="space-y-2">
          {variants.map((v) => (
            <div key={v.id} className="p-3 rounded-lg border border-border bg-background/50 hover:bg-muted/20 transition space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${v.is_default ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                    {v.is_default ? "Default" : "Variant"}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-medium">{v.sku || "No SKU"}</span>
                      {v.barcode && <span className="text-xs text-muted-foreground font-mono">[{v.barcode}]</span>}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {Number(v.price).toFixed(2)} AZN • {v.unit_of_measure}
                      {v.track_stock === false ? " • Untracked" : v.low_stock_threshold != null ? ` • Threshold: ${v.low_stock_threshold}` : ""}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right mr-2">
                    <span className={`font-mono text-sm font-bold ${v.track_stock === false ? "text-muted-foreground" : v.on_hand <= 0 ? "text-destructive" : v.low_stock_threshold != null && v.on_hand <= v.low_stock_threshold ? "text-orange-400" : "text-emerald-500"}`}>
                      {v.on_hand} on hand
                    </span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => editingId === v.id ? setEditingId(null) : startEdit(v)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
                    >
                      <Pencil size={12} /> {editingId === v.id ? "Close" : "Edit"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveHistoryVariant(v)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
                    title="View immutable movement ledger"
                  >
                    <History size={13} /> Audit
                  </button>
                </div>
              </div>

              {isAdmin && editingId === v.id && (
                <form onSubmit={(e) => handleSaveEdit(e, v)} className="pt-3 border-t border-border/60 space-y-3">
                  {editError && <p role="alert" className="text-xs text-destructive">{editError}</p>}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor={`edit-sku-${v.id}`} className="text-xs text-muted-foreground">SKU</label>
                      <input id={`edit-sku-${v.id}`} value={editSku} onChange={(e) => setEditSku(e.target.value)} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                    </div>
                    <div>
                      <label htmlFor={`edit-barcode-${v.id}`} className="text-xs text-muted-foreground">Barcode</label>
                      <input id={`edit-barcode-${v.id}`} value={editBarcode} onChange={(e) => setEditBarcode(e.target.value)} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                    </div>
                    <div>
                      <label htmlFor={`edit-price-${v.id}`} className="text-xs text-muted-foreground">Price (AZN)</label>
                      <input id={`edit-price-${v.id}`} type="number" min={0} step="0.01" value={editPrice} onChange={(e) => setEditPrice(Number(e.target.value))} required className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                    </div>
                    <div>
                      <label htmlFor={`edit-cost-${v.id}`} className="text-xs text-muted-foreground">Cost Price</label>
                      <input id={`edit-cost-${v.id}`} type="number" min={0} step="0.01" value={editCostPrice} onChange={(e) => setEditCostPrice(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background" />
                    </div>
                    <div>
                      <label htmlFor={`edit-threshold-${v.id}`} className="text-xs text-muted-foreground">Low Stock Threshold</label>
                      <input id={`edit-threshold-${v.id}`} type="number" min={0} value={editLowThreshold} onChange={(e) => setEditLowThreshold(e.target.value)} disabled={!editTrackStock} className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background disabled:opacity-50" />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground self-end pb-2 cursor-pointer">
                      <input type="checkbox" checked={editTrackStock} onChange={(e) => setEditTrackStock(e.target.checked)} className="rounded" />
                      Track stock
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="submit" disabled={editSaving} className="px-3 py-1.5 rounded bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50">
                      {editSaving ? "Saving..." : "Save Variant"}
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1.5 rounded bg-muted text-muted-foreground text-xs hover:bg-muted/80">
                      Cancel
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
          <span>Staff account: Prices are read-only and wholesale costs are hidden.</span>
        </div>
      )}

      {activeHistoryVariant && (
        <VariantMovementHistoryModal
          variantId={activeHistoryVariant.id}
          variantLabel={`Variant: ${activeHistoryVariant.sku || activeHistoryVariant.id} (${activeHistoryVariant.price} AZN)`}
          onClose={() => setActiveHistoryVariant(null)}
        />
      )}
    </div>
  );
}
