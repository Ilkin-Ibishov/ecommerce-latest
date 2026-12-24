import { useState } from "react";
import { Panel } from "@/components/ui/panel";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { changeProductStatus, statusFailureText, type ProductStatus } from "../products/product-status";

const OPTIONS: Array<{ value: ProductStatus; label: string; hint: string }> = [
  { value: "active", label: "Admin.Products.status.filterActive", hint: "Admin.Products.status.activeHint" },
  { value: "hidden", label: "Admin.Products.status.hiddenPill", hint: "Admin.Products.status.hiddenHint" },
  { value: "archived", label: "Admin.Products.status.archivedPill", hint: "Admin.Products.status.archivedHint" },
];

/**
 * #658: where an existing product is sold. The choice saves at once (not with the form), as in the products list,
 * so the database's checks (gift box part, open batch, plan limit) answer straight away. Archiving asks first.
 */
export function StatusPanel({ productId, status, onChange, stock }: {
  productId: string;
  status: ProductStatus;
  onChange: (next: ProductStatus) => void;
  stock: number;
}) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const apply = async (next: ProductStatus) => {
    setSaving(true);
    setError(null);
    const result = await changeProductStatus([productId], next);
    setSaving(false);
    if (result.error) { setError(result.error === "network" ? t("Admin.Common.networkError") : t("Admin.Common.error")); return; }
    if (result.failed.length > 0) { setError(statusFailureText(t, result.failed)); return; }
    onChange(next);
  };

  const choose = (next: ProductStatus) => {
    if (next === status || saving) return;
    if (next === "archived") setConfirmArchive(true);
    else void apply(next);
  };

  return (
    <Panel tone="muted" title={t("Admin.Products.status.panelTitle")}>
      <fieldset disabled={saving} className="space-y-2">
        <legend className="sr-only">{t("Admin.Products.status.panelTitle")}</legend>
        {OPTIONS.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors",
              status === o.value ? "border-foreground bg-background" : "border-border hover:border-foreground/40",
            )}
          >
            <input
              type="radio"
              name={`status-${productId}`}
              value={o.value}
              checked={status === o.value}
              onChange={() => choose(o.value)}
              className="mt-1 size-4 accent-foreground"
            />
            <span className="min-w-0">
              <span className="block text-[15px] text-foreground">{t(o.label)}</span>
              <span className="block text-xs text-muted-foreground">{t(o.hint)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <ConfirmDialog
        open={confirmArchive}
        title={t("Admin.Products.status.archiveTitle")}
        message={[
          t("Admin.Products.status.archiveThis"),
          stock > 0 ? t("Admin.Products.status.archiveStock").replace("{units}", String(stock)) : "",
        ].filter(Boolean).join(" ")}
        confirmLabel={t("Admin.Products.status.archive")}
        cancelLabel={t("Admin.Common.cancel")}
        onConfirm={() => { setConfirmArchive(false); void apply("archived"); }}
        onCancel={() => setConfirmArchive(false)}
      />
    </Panel>
  );
}
