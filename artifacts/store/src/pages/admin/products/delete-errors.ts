/** The API answer when a product has stock or sales history (older servers sent `cost_immutable` or an English sentence). */
export const PRODUCT_HAS_HISTORY = "product_has_history";

interface Refusal { error?: unknown; code?: unknown }

export function isHistoryRefusal(r: Refusal | undefined): boolean {
  const msg = typeof r?.error === "string" ? r.error : "";
  return (
    msg === PRODUCT_HAS_HISTORY ||
    msg === "cost_immutable" ||
    /stock or sales history/i.test(msg) ||
    r?.code === PRODUCT_HAS_HISTORY ||
    r?.code === "ST062" ||
    r?.code === "23503"
  );
}

/** Translated text for a refused delete. `failed` is the bulk answer's per-product list (empty for a single delete). */
export function deleteErrorText(
  t: (key: string) => string,
  data: Refusal & { failed?: unknown },
): string {
  const failed = Array.isArray(data.failed) ? (data.failed as Refusal[]) : [];
  if (failed.length === 0) return isHistoryRefusal(data) ? t("Admin.Products.hasHistory") : t("Admin.Common.error");
  const history = failed.filter(isHistoryRefusal).length;
  const other = failed.length - history;
  const line = (count: number, reason: string) => t("Admin.Products.bulkNotDeleted").replace("{count}", String(count)).replace("{reason}", reason);
  return [
    history > 0 ? line(history, t("Admin.Products.hasHistory")) : "",
    other > 0 ? line(other, t("Admin.Common.error")) : "",
  ].filter(Boolean).join(" ");
}
