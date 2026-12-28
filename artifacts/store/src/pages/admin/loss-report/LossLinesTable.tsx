import { useI18n } from "@/lib/i18n/context";
import { Money } from "@/components/ui/money";
import { WRITE_OFF_REASONS } from "@/lib/stock-items-error";
import { countsUnits, type LossLine } from "./group";

/** The label of a write-off reason code; a code outside the six (notes written before S4) reads as "other". */
export function reasonLabel(t: (key: string) => string, reason: string | null): string {
  if (!reason) return "";
  if (reason === "faulty") return t("Admin.Returns.reason_faulty"); // S11: a faulty item a customer brought back
  const known = (WRITE_OFF_REASONS as ReadonlyArray<string>).includes(reason);
  return known ? t(`Admin.WriteOffReasons.${reason}`) : t("Admin.WriteOffReasons.other");
}

/** One table of loss lines: kind, reason (write-offs only), units, value. */
export function LossLinesTable({ caption, lines }: { caption: string; lines: LossLine[] }) {
  const { t } = useI18n();
  return (
    <div className="rounded-2xl border border-border bg-card overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="text-left px-4 py-3 font-semibold text-foreground">{caption}</caption>
        <thead className="text-xs text-muted-foreground border-y border-border bg-muted/30">
          <tr>
            <th scope="col" className="text-left px-4 py-2 font-medium">{t("Admin.StockLoss.columnKind")}</th>
            <th scope="col" className="text-left px-4 py-2 font-medium">{t("Admin.StockLoss.columnReason")}</th>
            <th scope="col" className="text-right px-4 py-2 font-medium">{t("Admin.StockLoss.columnUnits")}</th>
            <th scope="col" className="text-right px-4 py-2 font-medium">{t("Admin.StockLoss.columnValue")}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={`${line.kind}|${line.reason ?? ""}`} className="border-b border-border last:border-0">
              <td className="px-4 py-2">{t(`Admin.StockLoss.kind_${line.kind}`)}</td>
              <td className="px-4 py-2 text-muted-foreground">{reasonLabel(t, line.reason)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{countsUnits(line.kind) ? line.units : "—"}</td>
              <td className="px-4 py-2 text-right">
                <Money value={line.value} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
