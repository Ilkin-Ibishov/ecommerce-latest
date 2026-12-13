import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, Download, Upload } from "lucide-react";
import type { ProductImportResult, ProductImportRowResult } from "@workspace/api-client-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { applyMapping, guessMapping, IMPORT_FIELDS, parseCsv, TEMPLATE_CSV, type ImportField } from "@/lib/product-import/parse";

const BATCH = 200;
const MAX_ROWS = 5000;
type Summary = ProductImportResult["summary"];

async function runImport(rows: Array<Record<string, string>>, dryRun: boolean) {
  const results: ProductImportRowResult[] = [];
  const summary: Summary = { create: 0, update: 0, unchanged: 0, error: 0 };
  for (let i = 0; i < rows.length; i += BATCH) {
    const res = await adminJson<ProductImportResult>(apiUrl("/admin/products/import"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dry_run: dryRun, rows: rows.slice(i, i + BATCH) }),
    });
    for (const r of res.rows) results.push({ ...r, row: r.row + i });
    (Object.keys(summary) as Array<keyof Summary>).forEach((k) => { summary[k] += res.summary[k]; });
  }
  return { results, summary };
}

export default function ProductImportPage() {
  const { t } = useI18n();
  const [table, setTable] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<number, ImportField | "">>({});
  const [outcome, setOutcome] = useState<{ dryRun: boolean; results: ProductImportRowResult[]; summary: Summary } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headers = table[0] ?? [];
  const mapped = useMemo(() => applyMapping(table.slice(1), mapping), [table, mapping]);
  const hasSku = Object.values(mapping).includes("sku");
  const tooMany = mapped.length > MAX_ROWS;

  const onFile = async (file: File | undefined) => {
    setOutcome(null);
    setError(null);
    if (!file) return;
    const rows = parseCsv(await file.text());
    setTable(rows);
    setMapping(guessMapping(rows[0] ?? []));
  };

  const run = async (dryRun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setOutcome({ dryRun, ...(await runImport(mapped, dryRun)) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Admin.ProductImport.failed"));
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "product-import-template.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  const actionLabel = {
    create: t("Admin.ProductImport.actionCreate"), update: t("Admin.ProductImport.actionUpdate"),
    unchanged: t("Admin.ProductImport.actionUnchanged"), error: t("Admin.ProductImport.actionError"),
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <Link href="/admin/products" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} /> {t("Admin.ProductImport.back")}
      </Link>
      <h1 className="text-2xl font-bold">{t("Admin.ProductImport.title")}</h1>
      <p className="text-sm text-muted-foreground">{t("Admin.ProductImport.intro")}</p>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-primary/90">
          <Upload size={16} /> {t("Admin.ProductImport.chooseFile")}
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm border hover:bg-muted">
          <Download size={16} /> {t("Admin.ProductImport.template")}
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {headers.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">{t("Admin.ProductImport.mapping")} <span className="text-sm font-normal text-muted-foreground">({mapped.length} {t("Admin.ProductImport.rows")})</span></h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {headers.map((h, i) => (
              <label key={i} className="flex items-center justify-between gap-3 text-sm border rounded-lg px-3 py-2">
                <span className="truncate">{h || `#${i + 1}`}<span className="block text-xs text-muted-foreground truncate">{table[1]?.[i]}</span></span>
                <select className="border rounded px-2 py-1 bg-background" value={mapping[i] ?? ""}
                  onChange={(e) => { setOutcome(null); setMapping({ ...mapping, [i]: e.target.value as ImportField | "" }); }}>
                  <option value="">{t("Admin.ProductImport.skipColumn")}</option>
                  {IMPORT_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
            ))}
          </div>
          {!hasSku && <p className="text-sm text-destructive">{t("Admin.ProductImport.skuMissing")}</p>}
          {tooMany && <p className="text-sm text-destructive">{t("Admin.ProductImport.tooMany")}</p>}
          <div className="flex gap-3">
            <button type="button" disabled={busy || !hasSku || tooMany || mapped.length === 0} onClick={() => void run(true)}
              className="px-4 py-2 rounded-lg text-sm border hover:bg-muted disabled:opacity-50">{t("Admin.ProductImport.preview")}</button>
            <button type="button" disabled={busy || !outcome?.dryRun || outcome.summary.create + outcome.summary.update === 0} onClick={() => void run(false)}
              className="px-4 py-2 rounded-lg text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50">{t("Admin.ProductImport.import")}</button>
          </div>
        </section>
      )}

      {outcome && (
        <section className="space-y-3" aria-live="polite">
          <h2 className="font-semibold">{outcome.dryRun ? t("Admin.ProductImport.previewResult") : t("Admin.ProductImport.importResult")}</h2>
          <p className="text-sm">
            {actionLabel.create}: {outcome.summary.create} · {actionLabel.update}: {outcome.summary.update} · {actionLabel.unchanged}: {outcome.summary.unchanged} · {actionLabel.error}: {outcome.summary.error}
          </p>
          <div className="overflow-x-auto border rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left"><tr>
                <th className="p-2">#</th><th className="p-2">SKU</th><th className="p-2">{t("Admin.ProductImport.action")}</th><th className="p-2">{t("Admin.ProductImport.details")}</th>
              </tr></thead>
              <tbody>
                {outcome.results.filter((r) => r.action !== "unchanged" || r.warnings?.length).map((r) => (
                  <tr key={r.row} className="border-t align-top">
                    <td className="p-2">{r.row + 1}</td><td className="p-2">{r.sku}</td><td className="p-2">{actionLabel[r.action]}</td>
                    <td className="p-2 text-destructive">{r.errors.map((e) => e.message).join("; ")}
                      {r.new_categories?.length ? <span className="text-muted-foreground">{t("Admin.ProductImport.newCategories")}: {r.new_categories.join(", ")}</span> : null}
                      {r.warnings?.length ? <span className="block text-muted-foreground">{t("Admin.ProductImport.oneCategory")}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
