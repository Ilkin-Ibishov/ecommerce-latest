import { useState } from "react";
import { Plus, X } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "../ConfirmDialog";

export interface ProductOptionValueDto { id: string; value: string; sort_order: number }
export interface ProductOptionTypeDto { id: string; name: string; sort_order: number; values: ProductOptionValueDto[] }

interface Props { productId: string; optionTypes: ProductOptionTypeDto[]; onChanged: () => Promise<void> }

async function readOptionError(res: Response, existsMsg: string, inUseMsg: string, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  if (res.status === 409 && (json.code === "option_type_exists" || json.code === "option_value_exists")) return existsMsg;
  if (res.status === 409 && (json.code === "option_in_use" || json.code === "option_value_in_use")) return inUseMsg;
  return json.error || fallback;
}

export function ProductOptionsPanel({ productId, optionTypes, onChanged }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [rawValues, setRawValues] = useState("");
  const [valueDrafts, setValueDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ url: string; message: string } | null>(null);

  const runAction = async (url: string, init: RequestInit, failKey: "Admin.Variants.optionCreateFailed" | "Admin.Variants.optionDeleteFailed", onOk?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(url), init);
      if (!res.ok) throw new Error(await readOptionError(res, t("Admin.Variants.optionExists"), t("Admin.Variants.optionInUse"), t(failKey)));
      onOk?.();
      await onChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t(failKey));
    } finally {
      setBusy(false);
    }
  };

  const addType = () => {
    if (busy) return;
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const values = rawValues.split(",").map((v) => v.trim()).filter(Boolean);
    void runAction(`/admin/products/${productId}/options`, {
      method: "POST",
      body: JSON.stringify({ name: trimmedName, ...(values.length ? { values } : {}) }),
    }, "Admin.Variants.optionCreateFailed", () => { setName(""); setRawValues(""); });
  };

  const addValue = (optionTypeId: string) => {
    if (busy) return;
    const trimmed = (valueDrafts[optionTypeId] ?? "").trim();
    if (!trimmed) return;
    void runAction(`/admin/options/${optionTypeId}/values`, {
      method: "POST",
      body: JSON.stringify({ value: trimmed }),
    }, "Admin.Variants.optionCreateFailed", () => setValueDrafts((p) => ({ ...p, [optionTypeId]: "" })));
  };

  const removeType = (ot: ProductOptionTypeDto) => {
    if (busy) return;
    setConfirmDelete({
      url: `/admin/options/${ot.id}`,
      message: t("Admin.Variants.confirmDeleteOption").replace("{name}", ot.name),
    });
  };

  const removeValue = (v: ProductOptionValueDto) => {
    if (busy) return;
    setConfirmDelete({
      url: `/admin/option-values/${v.id}`,
      message: t("Admin.Variants.confirmDeleteValue").replace("{value}", v.value),
    });
  };

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{t("Admin.Variants.optionsTitle")}</h3>
        <p className="text-xs text-muted-foreground">{t("Admin.Variants.optionsHint")}</p>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

      {optionTypes.length > 0 && (
        <div className="space-y-2">
          {optionTypes.map((ot) => (
            <div key={ot.id} className="rounded-md border border-border bg-background px-3 py-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">{ot.name}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeType(ot)}
                  aria-label={t("Admin.Variants.removeOptionAria").replace("{name}", ot.name)}
                  className="text-muted-foreground hover:text-destructive disabled:opacity-50"
                >
                  <X size={14} aria-hidden />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {ot.values.map((v) => (
                  <span key={v.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs">
                    {v.value}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeValue(v)}
                      aria-label={t("Admin.Variants.removeValueAria").replace("{value}", v.value)}
                      className="text-muted-foreground hover:text-destructive disabled:opacity-50"
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                ))}
                <div className="flex items-center gap-1">
                  <input
                    value={valueDrafts[ot.id] ?? ""}
                    onChange={(e) => setValueDrafts((p) => ({ ...p, [ot.id]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addValue(ot.id); } }}
                    placeholder={t("Admin.Variants.addOptionValuePlaceholder")}
                    aria-label={`${ot.name}: ${t("Admin.Variants.addOptionValuePlaceholder")}`}
                    className="w-28 rounded border border-border bg-background px-2 py-0.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !(valueDrafts[ot.id] ?? "").trim()}
                    onClick={() => addValue(ot.id)}
                    className="rounded border border-border px-2 py-0.5 text-xs hover:bg-muted disabled:opacity-50"
                  >
                    {t("Admin.Variants.addValue")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("Admin.Variants.optionNamePlaceholder")}
          aria-label={t("Admin.Variants.matrixOptionName")}
          className="sm:w-36 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          value={rawValues}
          onChange={(e) => setRawValues(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addType(); } }}
          placeholder={t("Admin.Variants.optionValuesPlaceholder")}
          aria-label={t("Admin.Variants.matrixOptionValues")}
          className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
        />
        <button
          type="button"
          disabled={busy || !name.trim()}
          onClick={addType}
          className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
        >
          <Plus size={13} aria-hidden /> {t("Admin.Variants.addOption")}
        </button>
      </div>

      <ConfirmDialog
        open={confirmDelete !== null}
        title={t("Admin.Common.delete")}
        message={confirmDelete?.message ?? ""}
        confirmLabel={t("Admin.Common.delete")}
        cancelLabel={t("Admin.Common.cancel")}
        destructive={true}
        onConfirm={() => {
          const target = confirmDelete;
          setConfirmDelete(null);
          if (target) void runAction(target.url, { method: "DELETE" }, "Admin.Variants.optionDeleteFailed");
        }}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
