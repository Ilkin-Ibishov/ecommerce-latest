import { useI18n } from "@/lib/i18n/context";
import { VariantRow, type VariantRowContext } from "./VariantRow";
import type { VariantItem } from "./types";

export function VariantList({ loading, variants, context }: { loading: boolean; variants: VariantItem[]; context: VariantRowContext }) {
  const { t } = useI18n();
  const activeVariants = variants.filter((v) => !v.archived_at);
  const archivedVariants = variants.filter((v) => Boolean(v.archived_at));
  const renderVariantRow = (v: VariantItem) => <VariantRow key={v.id} variant={v} context={context} />;

  return loading ? (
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
  );
}
