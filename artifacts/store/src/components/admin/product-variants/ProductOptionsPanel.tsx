import { useState } from "react";
import { Plus } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "../ConfirmDialog";
import { OptionTypeCard } from "./OptionTypeCard";

export interface ProductOptionValueDto { id: string; value: string; sort_order: number }
export interface ProductOptionTypeDto { id: string; name: string; sort_order: number; values: ProductOptionValueDto[] }

interface Props { productId: string; optionTypes: ProductOptionTypeDto[]; onChanged: () => Promise<void> }

// Server error text is never shown: a known code gets its message, anything else the fallback.
async function readOptionError(res: Response, existsMsg: string, inUseMsg: string, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  if (res.status === 409 && (json.code === "option_type_exists" || json.code === "option_value_exists")) return existsMsg;
  if (res.status === 409 && (json.code === "option_in_use" || json.code === "option_value_in_use")) return inUseMsg;
  return fallback;
}

class OptionError extends Error {}

export function ProductOptionsPanel({ productId, optionTypes, onChanged }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [rawValues, setRawValues] = useState("");
  const [valueDrafts, setValueDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ url: string; message: string } | null>(null);

  const runAction = async (url: string, init: RequestInit, failKey: "Admin.Variants.optionCreateFailed" | "Admin.Variants.optionDeleteFailed" | "Admin.Variants.optionRenameFailed", onOk?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(url), init);
      if (!res.ok) throw new OptionError(await readOptionError(res, t("Admin.Variants.optionExists"), t("Admin.Variants.optionInUse"), t(failKey)));
      onOk?.();
      await onChanged();
    } catch (err: unknown) {
      setError(err instanceof OptionError ? err.message : t(failKey));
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

  const rename = (url: string, body: { name: string } | { value: string }, done: () => void) =>
    void runAction(url, { method: "PATCH", body: JSON.stringify(body) }, "Admin.Variants.optionRenameFailed", done);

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
            <OptionTypeCard
              key={ot.id}
              optionType={ot}
              busy={busy}
              valueDraft={valueDrafts[ot.id] ?? ""}
              onDraftChange={(text) => setValueDrafts((p) => ({ ...p, [ot.id]: text }))}
              onAddValue={() => addValue(ot.id)}
              onRemoveType={() => removeType(ot)}
              onRemoveValue={removeValue}
              onRenameType={(next, done) => rename(`/admin/options/${ot.id}`, { name: next }, done)}
              onRenameValue={(v, next, done) => rename(`/admin/option-values/${v.id}`, { value: next }, done)}
            />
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
