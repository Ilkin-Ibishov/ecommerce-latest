import { useState, useEffect } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { unitLabel } from "@/lib/unit-label";
import { VariantMovementHistoryModal } from "./VariantMovementHistoryModal";
import { BarcodeScannerDialog } from "./BarcodeScannerDialog";
import { BarcodeLabelPrintDialog, type PrintableLabelItem } from "./BarcodeLabelPrintDialog";
import { fetchBarcodeLabels } from "@/lib/barcode-api";
import { Plus, History, Layers, AlertCircle, Pencil, Printer, X } from "lucide-react";
import { ConfirmDialog } from "./ConfirmDialog";
import { ProductOptionsPanel, type ProductOptionTypeDto } from "./product-variants/ProductOptionsPanel";
import { VariantLifecycleButtons } from "./product-variants/VariantLifecycleButtons";
import {
  EMPTY_VARIANT_DRAFT,
  VariantFormFields,
  parseLowStockThreshold,
  type VariantDraft,
} from "./product-variants/VariantFormFields";

interface VariantOptionBadge {
  option_type_id: string;
  option_type_name: string;
  option_value_id: string;
  value: string;
}

interface VariantItem {
  id: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  on_hand: number;
  unit_of_measure: string;
  track_stock?: boolean;
  low_stock_threshold?: number | null;
  cost_price?: number | null;
  cost_is_free?: boolean;
  is_default: boolean;
  sort_order: number;
  archived_at?: string | null;
  options?: VariantOptionBadge[];
}

async function readVariantError(res: Response, duplicateBarcodeMsg: string, duplicateComboMsg: string, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  if (res.status === 409 && json.code === "variant_barcodes_store_barcode_key") return duplicateBarcodeMsg;
  if (res.status === 409 && json.code === "variant_option_combo_exists") return duplicateComboMsg;
  return json.error || fallback;
}

function selectedOptionIds(optionValues: Record<string, string>): string[] {
  return Object.values(optionValues).filter(Boolean);
}

export function ProductVariantManager({
  productId,
  onDefaultVariantBarcodeChange,
  onDefaultVariantChange,
  onVariantsChanged,
}: {
  productId: string;
  onDefaultVariantBarcodeChange?: (barcode: string) => void;
  onDefaultVariantChange?: (v: { barcode: string; price: number; sku: string | null }) => void;
  onVariantsChanged?: () => void;
}) {
  const { t } = useI18n();
  const { allows, loading: roleLoading } = useAdminRole();
  // #541: the add and edit forms send the list price and the cost, so they need products.manage + money.view (the
  // POST and PATCH variant routes refuse or strip them otherwise). Fail closed while the session loads.
  const editsVariants = !roleLoading && allows("products.manage+money.view");
  const showStaffNotice = !roleLoading && !editsVariants;

  const [variants, setVariants] = useState<VariantItem[]>([]);
  const [optionTypes, setOptionTypes] = useState<ProductOptionTypeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeHistoryVariant, setActiveHistoryVariant] = useState<VariantItem | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [addDraft, setAddDraft] = useState<VariantDraft>(EMPTY_VARIANT_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<VariantDraft>(EMPTY_VARIANT_DRAFT);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [scanTarget, setScanTarget] = useState<"add" | "edit" | null>(null);
  const [printItems, setPrintItems] = useState<PrintableLabelItem[] | null>(null);
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<VariantItem | null>(null);

  const patchAdd = (patch: Partial<VariantDraft>) => setAddDraft((d) => ({ ...d, ...patch }));
  const patchEdit = (patch: Partial<VariantDraft>) => setEditDraft((d) => ({ ...d, ...patch }));

  const fetchVariants = async (cancelled?: { current: boolean }, notify = false) => {
    setLoadError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`));
      if (cancelled?.current) return;
      if (!res?.ok) {
        setLoadError(t("Admin.Variants.loadFailed"));
        return;
      }
      const json = await res.json();
      if (cancelled?.current) return;
      setVariants(json.variants || []);
      setOptionTypes(Array.isArray(json.option_types) ? json.option_types : []);
      if (notify) onVariantsChanged?.();
    } catch {
      if (!cancelled?.current) setLoadError(t("Admin.Variants.loadFailed"));
    } finally {
      if (!cancelled?.current) setLoading(false);
    }
  };

  useEffect(() => {
    const cancelled = { current: false };
    void fetchVariants(cancelled);
    return () => { cancelled.current = true; };
  }, [productId, editsVariants]);

  const startEdit = (v: VariantItem) => {
    setEditingId(v.id);
    const optionValues: Record<string, string> = {};
    for (const opt of v.options ?? []) optionValues[opt.option_type_id] = opt.option_value_id;
    setEditDraft({
      ...EMPTY_VARIANT_DRAFT,
      sku: v.sku ?? "",
      barcode: v.barcode ?? "",
      price: String(Number(v.price ?? 0)),
      uom: v.unit_of_measure ?? "",
      costPrice: v.cost_price == null ? "" : String(Number(v.cost_price)),
      costIsFree: Boolean(v.cost_is_free),
      trackStock: v.track_stock !== false,
      lowThreshold: v.low_stock_threshold != null ? String(v.low_stock_threshold) : "",
      optionValues,
    });
    setEditError(null);
  };

  const validatePrice = (raw: string, trackStock: boolean): { ok: true; value: number } | { ok: false; message: string } => {
    const num = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(num) || num < 0) {
      return { ok: false, message: trackStock ? t("Admin.Variants.pricePositiveRequired") : t("Admin.Variants.priceNonNegativeRequired") };
    }
    if (trackStock && num <= 0) return { ok: false, message: t("Admin.Variants.pricePositiveRequired") };
    return { ok: true, value: num };
  };

  const handleSaveEdit = async (e: React.FormEvent, variant: VariantItem) => {
    e.preventDefault();
    if (!editsVariants) return;
    const priceCheck = validatePrice(editDraft.price, editDraft.trackStock);
    if (!priceCheck.ok) { setEditError(priceCheck.message); return; }

    const rawCost = editDraft.costPrice.trim();
    const initialCostStr = variant.cost_price == null ? "" : String(Number(variant.cost_price));
    const costChanged = rawCost !== initialCostStr || editDraft.costIsFree !== Boolean(variant.cost_is_free);
    let costPayload: Record<string, unknown> = {};
    if (costChanged && rawCost !== "") {
      const costNum = Number(rawCost);
      if (!Number.isFinite(costNum) || costNum < 0) { setEditError(t("Admin.Variants.costInvalid")); return; }
      if (costNum === 0 && editDraft.trackStock && !editDraft.costIsFree) { setEditError(t("Admin.Variants.costFreeTickRequired")); return; }
      costPayload = { cost_price: costNum, ...(costNum === 0 && editDraft.costIsFree ? { cost_is_free: true } : {}) };
    } else if (costChanged && rawCost === "" && variant.cost_price != null) {
      setEditError(t("Admin.Variants.costInvalid"));
      return;
    }

    setEditSaving(true);
    setEditError(null);
    try {
      const payload: Record<string, unknown> = {
        sku: editDraft.sku.trim() || null,
        barcode: editDraft.barcode.trim() || null,
        price: priceCheck.value,
        unit_of_measure: editDraft.uom.trim() || variant.unit_of_measure || "pcs",
        ...costPayload,
        low_stock_threshold: parseLowStockThreshold(editDraft.trackStock, editDraft.lowThreshold),
        ...(optionTypes.length > 0 ? { option_value_ids: selectedOptionIds(editDraft.optionValues) } : {}),
      };
      if (editDraft.trackStock !== (variant.track_stock !== false)) {
        payload.track_stock = editDraft.trackStock;
      }
      const res = await adminFetch(apiUrl(`/admin/variants/${variant.id}`), {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await readVariantError(res, t("Admin.Barcode.duplicateBarcode"), t("Admin.Variants.optionComboExists"), t("Admin.Variants.updateFailed")));
      }
      setEditingId(null);
      if (variant.is_default) {
        onDefaultVariantBarcodeChange?.(editDraft.barcode.trim());
        const nextPrice = Number(editDraft.price);
        if (Number.isFinite(nextPrice)) {
          onDefaultVariantChange?.({
            barcode: editDraft.barcode.trim(),
            price: nextPrice,
            sku: editDraft.sku.trim() || null,
          });
        }
      }
      await fetchVariants(undefined, true);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : t("Admin.Variants.updateFailed"));
    } finally {
      setEditSaving(false);
    }
  };

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editsVariants) return;
    const priceCheck = validatePrice(addDraft.price, addDraft.trackStock);
    if (!priceCheck.ok) { setError(priceCheck.message); return; }

    const rawCost = addDraft.costPrice.trim();
    const costNum = Number(rawCost);
    if (rawCost === "" || !Number.isFinite(costNum) || costNum < 0) { setError(t("Admin.Variants.costInvalid")); return; }
    if (costNum === 0 && addDraft.trackStock && !addDraft.costIsFree) { setError(t("Admin.Variants.costFreeTickRequired")); return; }

    const initQty = Number(addDraft.initialQty);
    if (!Number.isFinite(initQty) || initQty < 0) { setError(t("Admin.Variants.initialQtyInvalid")); return; }

    setSaving(true);
    setError(null);
    try {
      const optionValueIds = selectedOptionIds(addDraft.optionValues);
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`), {
        method: "POST",
        body: JSON.stringify({
          sku: addDraft.sku.trim() || null,
          barcode: addDraft.barcode.trim() || null,
          price: priceCheck.value,
          initial_quantity: addDraft.trackStock ? initQty : 0,
          unit_of_measure: addDraft.uom.trim() || "pcs",
          cost_price: costNum,
          ...(costNum === 0 && addDraft.costIsFree ? { cost_is_free: true } : {}),
          track_stock: addDraft.trackStock,
          low_stock_threshold: parseLowStockThreshold(addDraft.trackStock, addDraft.lowThreshold),
          ...(optionValueIds.length > 0 ? { option_value_ids: optionValueIds } : {}),
        }),
      });
      if (!res.ok) {
        throw new Error(await readVariantError(res, t("Admin.Barcode.duplicateBarcode"), t("Admin.Variants.optionComboExists"), t("Admin.Variants.createFailed")));
      }
      setShowAddForm(false);
      setAddDraft((prev) => ({ ...EMPTY_VARIANT_DRAFT, uom: prev.uom }));
      await fetchVariants(undefined, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("Admin.Variants.createFailed"));
    } finally {
      setSaving(false);
    }
  };

  const runLifecycleAction = async (v: VariantItem, action: "set-default" | "archive" | "restore") => {
    setLifecycleBusyId(v.id);
    setLifecycleError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/variants/${v.id}/${action}`), { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.code === "ST219" || json.error === "variant_is_default") {
          setLifecycleError(t("Admin.Variants.archiveDefaultBlocked"));
        } else if (json.code === "ST220" || json.error === "variant_has_active_reservations") {
          setLifecycleError(t("Admin.Variants.archiveReservationsBlocked"));
        } else if (json.code === "ST217" || json.error === "product_in_gift_box") {
          setLifecycleError(t("Admin.Variants.archiveGiftBoxBlocked"));
        } else {
          const fallback = action === "set-default"
            ? t("Admin.Variants.setDefaultFailed")
            : action === "archive"
              ? t("Admin.Variants.archiveFailed")
              : t("Admin.Variants.restoreFailed");
          setLifecycleError(json.error || fallback);
        }
        return;
      }
      if (action === "set-default") {
        onDefaultVariantBarcodeChange?.(v.barcode ?? "");
        onDefaultVariantChange?.({ barcode: v.barcode ?? "", price: Number(v.price), sku: v.sku ?? null });
      }
      if (action === "archive" && editingId === v.id) setEditingId(null);
      await fetchVariants(undefined, true);
    } catch {
      setLifecycleError(
        action === "set-default"
          ? t("Admin.Variants.setDefaultFailed")
          : action === "archive"
            ? t("Admin.Variants.archiveFailed")
            : t("Admin.Variants.restoreFailed"),
      );
    } finally {
      setLifecycleBusyId(null);
    }
  };

  const activeVariants = variants.filter((v) => !v.archived_at);
  const archivedVariants = variants.filter((v) => Boolean(v.archived_at));

  const renderVariantRow = (v: VariantItem) => {
    const isArchived = Boolean(v.archived_at);
    return (
      <div
        key={v.id}
        className={`p-3 rounded-lg border border-border transition space-y-3 ${isArchived ? "bg-muted/20 opacity-75" : "bg-background/50 hover:bg-muted/20"}`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <span className={`shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${isArchived ? "bg-muted text-muted-foreground" : v.is_default ? "bg-primary/10 text-brand" : "bg-muted text-muted-foreground"}`}>
              {isArchived ? t("Admin.Variants.archived") : v.is_default ? t("Admin.Variants.default") : t("Admin.Variants.variant")}
            </span>
            <div className="min-w-0">
              {Array.isArray(v.options) && v.options.length > 0 && (
                <div className="mb-1 flex flex-wrap gap-1">
                  {v.options.map((opt) => (
                    <span key={opt.option_value_id} className="rounded bg-primary/10 px-2 py-0.5 text-xs font-medium text-foreground">
                      {opt.option_type_name ? `${opt.option_type_name}: ${opt.value}` : opt.value}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="break-all font-mono text-sm font-medium">{v.sku || t("Admin.Variants.noSku")}</span>
                {v.barcode && <span className="text-xs text-muted-foreground font-mono">[{v.barcode}]</span>}
              </div>
              <span className="text-xs text-muted-foreground">
                {Number(v.price).toFixed(2)} AZN • {unitLabel(t, v.unit_of_measure)}
                {v.track_stock === false ? ` • ${t("Admin.Variants.untracked")}` : v.low_stock_threshold != null ? ` • ${t("Admin.Variants.threshold").replace("{value}", String(v.low_stock_threshold))}` : ""}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap">
            <div className="mr-auto sm:mr-2 sm:text-right">
              <span className={`font-mono text-sm font-bold ${v.track_stock === false ? "text-muted-foreground" : v.on_hand <= 0 ? "text-destructive" : v.low_stock_threshold != null && v.on_hand <= v.low_stock_threshold ? "text-orange-400" : "text-emerald-500"}`}>
                {t("Admin.Variants.onHand").replace("{count}", String(v.on_hand))}
              </span>
            </div>
            {editsVariants && (
              <VariantLifecycleButtons
                isDefault={v.is_default}
                isArchived={isArchived}
                busy={lifecycleBusyId === v.id}
                onSetDefault={() => void runLifecycleAction(v, "set-default")}
                onArchive={() => setArchiveTarget(v)}
                onRestore={() => void runLifecycleAction(v, "restore")}
              />
            )}
            {editsVariants && !isArchived && (
              <button
                type="button"
                onClick={() => editingId === v.id ? setEditingId(null) : startEdit(v)}
                className="flex items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
              >
                <Pencil size={12} /> {editingId === v.id ? t("Admin.Variants.close") : t("Admin.Common.edit")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveHistoryVariant(v)}
              className="flex items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
              title={t("Admin.Variants.auditTitle")}
            >
              <History size={13} /> {t("Admin.Variants.audit")}
            </button>
          </div>
        </div>

        {editsVariants && !isArchived && editingId === v.id && (
          <form onSubmit={(e) => handleSaveEdit(e, v)} noValidate className="pt-3 border-t border-border/60 space-y-3">
            {editError && <p role="alert" className="text-xs text-destructive">{editError}</p>}
            <VariantFormFields mode="edit" idPrefix={v.id} draft={editDraft} optionTypes={optionTypes} onChange={patchEdit} onScanClick={() => setScanTarget("edit")} />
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
    );
  };

  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Layers className="shrink-0 text-brand" size={20} />
          <div>
            <h2 className="font-semibold">{t("Admin.Variants.title")}</h2>
            <p className="text-xs text-muted-foreground">{t("Admin.Variants.subtitle")}</p>
          </div>
        </div>
        {editsVariants && (
          <div className="flex flex-wrap items-center gap-2">
            {variants.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const items = await fetchBarcodeLabels([productId]).catch(() => null);
                  if (items) setPrintItems(items);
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
              {showAddForm ? <X size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
              {showAddForm ? t("Admin.Common.cancel") : t("Admin.Variants.add")}
            </button>
          </div>
        )}
      </div>

      {editsVariants && (
        <ProductOptionsPanel productId={productId} optionTypes={optionTypes} onChanged={fetchVariants} />
      )}

      {editsVariants && showAddForm && (
        <form onSubmit={handleCreateVariant} noValidate className="p-4 rounded-lg border border-border bg-muted/20 space-y-3">
          <h3 className="text-sm font-semibold">{t("Admin.Variants.newDetails")}</h3>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <VariantFormFields mode="add" idPrefix="add" draft={addDraft} optionTypes={optionTypes} onChange={patchAdd} onScanClick={() => setScanTarget("add")} />
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
            {saving ? t("Admin.Common.saving") : t("Admin.Variants.create")}
          </button>
        </form>
      )}

      {loadError && <p role="alert" className="text-xs text-destructive">{loadError}</p>}
      {lifecycleError && <p role="alert" className="text-xs text-destructive">{lifecycleError}</p>}

      {loading ? (
        <p className="text-sm text-muted-foreground">{t("Admin.Variants.loading")}</p>
      ) : variants.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">{t("Admin.Variants.none")}</p>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2">{activeVariants.map(renderVariantRow)}</div>
          {archivedVariants.length > 0 && (
            <details className="rounded-lg border border-dashed border-border p-3">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                {t("Admin.Variants.archivedSection").replace("{count}", String(archivedVariants.length))}
              </summary>
              <div className="mt-2 space-y-2">{archivedVariants.map(renderVariantRow)}</div>
            </details>
          )}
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
          if (scanTarget === "add") patchAdd({ barcode: code });
          else if (scanTarget === "edit") patchEdit({ barcode: code });
        }}
      />

      <BarcodeLabelPrintDialog
        open={printItems !== null}
        onOpenChange={(open) => { if (!open) setPrintItems(null); }}
        items={printItems ?? []}
        onBarcodeGenerated={(variantId, code) => {
          if (variants.find((v) => v.id === variantId)?.is_default) {
            onDefaultVariantBarcodeChange?.(code);
          }
          void fetchVariants();
        }}
      />
      <ConfirmDialog
        open={archiveTarget !== null}
        title={t("Admin.Variants.archiveTitle")}
        message={
          archiveTarget && archiveTarget.track_stock !== false && archiveTarget.on_hand > 0
            ? t("Admin.Variants.archiveStockWarning").replace("{count}", String(archiveTarget.on_hand))
            : t("Admin.Variants.archiveConfirm")
        }
        confirmLabel={t("Admin.Variants.archive")}
        cancelLabel={t("Admin.Common.cancel")}
        destructive={true}
        onConfirm={() => {
          const target = archiveTarget;
          setArchiveTarget(null);
          if (target) void runLifecycleAction(target, "archive");
        }}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
