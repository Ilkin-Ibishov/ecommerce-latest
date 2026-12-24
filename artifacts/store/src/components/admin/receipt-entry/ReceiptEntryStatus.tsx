import { useI18n } from "@/lib/i18n/context";
import type { FailedEntry } from "./types";

const REASON_KEYS = {
  notFound: "Admin.Receipts.barcodeNotFound",
  needsChoice: "Admin.Receipts.needsChoice",
  failed: "Admin.Receipts.lineNotAdded",
} as const;

const BUTTON = "min-h-10 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:bg-muted sm:min-h-8";

/** Lines that did not reach the receipt. They stay until someone repeats or removes them. */
export function ReceiptEntryStatus({ failed, onRetry, onChoose, onCreate, onRemove }: {
  failed: FailedEntry[];
  onRetry: (entry: FailedEntry) => void;
  onChoose: (entry: FailedEntry) => void;
  /** Missing when this person may not create products. */
  onCreate?: (entry: FailedEntry) => void;
  onRemove: (entry: FailedEntry) => void;
}) {
  const { t } = useI18n();
  if (failed.length === 0) return null;
  return (
    <ul role="alert" className="space-y-1">
      {failed.map((entry) => (
        <li key={entry.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span className="min-w-0 break-words">
            {t(REASON_KEYS[entry.reason]).replace(entry.reason === "failed" ? "{name}" : "{code}", () => entry.name)}
            {/* The person's own numbers: a retry sends exactly these. */}
            <span className="ml-2 tabular text-xs">
              {t("Admin.Receipts.quantity")}: {entry.quantity}
              {entry.unitCost !== undefined && ` · ${entry.unitCost.toFixed(2)} AZN`}
            </span>
          </span>
          <span className="flex flex-wrap gap-2">
            {entry.reason === "notFound" && onCreate && (
              <button type="button" onClick={() => onCreate(entry)} className={BUTTON}>{t("Admin.Receipts.createProduct")}</button>
            )}
            {entry.reason === "needsChoice" ? (
              <button type="button" onClick={() => onChoose(entry)} className={BUTTON}>{t("Admin.Common.select")}</button>
            ) : (
              <button type="button" onClick={() => onRetry(entry)} className={BUTTON}>{t("Admin.Common.retry")}</button>
            )}
            <button type="button" onClick={() => onRemove(entry)} aria-label={`${t("Admin.Common.delete")} ${entry.name}`} className={BUTTON}>
              {t("Admin.Common.delete")}
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}
