import { useCallback, useState } from "react";
import { useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { getTranslatedField } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { LookupBox } from "@/components/admin/counter/LookupBox";
import { VariantPicker } from "@/components/admin/counter/VariantPicker";
import { optionLabel, type LookupItem } from "@/components/admin/counter/types";

interface BundleLineProductTranslation {
  lang_code?: string;
  title?: string | null;
}

interface BundleLine {
  variant_id: string;
  quantity: number;
  product_variants: {
    sku: string | null;
    products?: { product_translations?: BundleLineProductTranslation[] | null } | null;
  } | null;
}

interface Bundle {
  id: string; name: string; bundle_price: number | null; is_active: boolean;
  bundle_lines: BundleLine[];
}
interface DraftLine { variant_id: string; label: string; quantity: number }
interface Draft { id?: string; name: string; price: string; lines: DraftLine[] }

const empty: Draft = { name: "", price: "", lines: [] };

function bundleLineLabel(line: BundleLine, locale: string, fallback = "?"): string {
  const translations = line.product_variants?.products?.product_translations ?? [];
  const title = getTranslatedField(
    translations as Array<{ lang_code?: string; [k: string]: unknown }>,
    locale,
    "title",
    "",
  );
  const sku = line.product_variants?.sku;
  if (title && sku) return `${title} (${sku})`;
  if (title) return title;
  return sku ?? fallback;
}

const PAGE_SIZE = 25;

// Owner-only bundle editor (M3 spec §10): a named list of variants and an optional price.
// No stock, no assembly; the till adds the lines and the server computes the discount.
export default function BundlesPage() {
  const { t, locale } = useI18n();
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const rawSearch = useSearch();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picker, setPicker] = useState<LookupItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirm, dialogProps } = useConfirm();

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (args.search.trim()) ps.set("q", args.search.trim());
      const data = await adminJson<Bundle[] | { items?: Bundle[]; total?: number }>(
        `${apiUrl("/admin/bundles")}?${ps.toString()}`,
        { signal: args.signal },
      );
      if (Array.isArray(data)) {
        return { rows: data, count: data.length };
      }
      return {
        rows: Array.isArray(data?.items) ? data.items : [],
        count: typeof data?.total === "number" ? data.total : 0,
      };
    },
    [],
  );

  const {
    rows: bundles,
    loading,
    error: loadError,
    refetch: load,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<Bundle>({
    fetcher,
    basePath: "/admin/bundles",
    pageSize: PAGE_SIZE,
  });

  const addLine = (item: LookupItem) => {
    setPicker(null);
    setDraft((d) => d && (d.lines.some((l) => l.variant_id === item.variant_id) ? d : {
      ...d, lines: [...d.lines, { variant_id: item.variant_id, label: `${item.title} ${optionLabel(item.options)}`.trim(), quantity: 1 }],
    }));
  };

  const save = async () => {
    if (!draft || saving) return;
    setError(null);
    setSaving(true);
    const body = JSON.stringify({
      name: draft.name.trim(),
      bundle_price: draft.price.trim() === "" ? null : Number(draft.price),
      lines: draft.lines.map(({ variant_id, quantity }) => ({ variant_id, quantity })),
    });
    try {
      await adminJson<{ id: string }>(apiUrl(draft.id ? `/admin/bundles/${draft.id}` : "/admin/bundles"), { method: draft.id ? "PUT" : "POST", body });
      setDraft(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const deactivate = (b: Bundle) => {
    confirm({
      title: t("Admin.Bundles.deactivate"),
      message: t("Admin.Bundles.deactivateConfirm").replace("{name}", b.name),
      destructive: true,
      onConfirm: async () => {
        setActionError(null);
        setBusyId(b.id);
        try {
          await adminJson(apiUrl(`/admin/bundles/${b.id}`), { method: "DELETE" });
          await load();
        } catch (e) {
          setActionError(e instanceof Error ? e.message : t("Admin.Bundles.deactivateFailed"));
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const activate = async (b: Bundle) => {
    setActionError(null);
    setBusyId(b.id);
    try {
      await adminJson<{ id: string }>(apiUrl(`/admin/bundles/${b.id}`), {
        method: "PUT",
        body: JSON.stringify({
          name: b.name,
          bundle_price: b.bundle_price,
          is_active: true,
          lines: b.bundle_lines.map(({ variant_id, quantity }) => ({ variant_id, quantity })),
        }),
      });
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : t("Admin.Bundles.activateFailed"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Bundles.title")}</h1>
        <div className="flex items-center gap-3">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
          <button type="button" onClick={() => { setError(null); setDraft({ ...empty }); }} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">{t("Admin.Bundles.new")}</button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{loadError.message}</span>
          <button type="button" onClick={() => void load()} className="px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium">{t("Admin.Common.retry")}</button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="text-xs font-medium underline py-3 -my-3 px-1">{t("Admin.Bundles.close")}</button>
        </div>
      )}

      {draft && (
        <section className="space-y-3 rounded-xl border border-border p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{t("Admin.Bundles.name")}
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full rounded border border-border bg-background px-2 py-1.5" />
            </label>
            <label className="text-sm">{t("Admin.Bundles.price")}
              <input type="number" min="0" step="0.01" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} className="mt-1 w-full rounded border border-border bg-background px-2 py-1.5" />
            </label>
          </div>
          <LookupBox disabled={!!picker} onResults={(items) => (items.length === 1 ? addLine(items[0]) : setPicker(items))} />
          <ul className="space-y-1 text-sm">
            {draft.lines.map((l, i) => (
              <li key={l.variant_id} className="flex items-center gap-2">
                <span className="flex-1">{l.label}</span>
                <input type="number" min="1" step="1" value={l.quantity} aria-label={t("Admin.Bundles.quantity")}
                  onChange={(e) => setDraft({ ...draft, lines: draft.lines.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)) })}
                  className="w-16 rounded border border-border bg-background px-2 py-1 text-right" />
                <button type="button" onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, j) => j !== i) })} className="text-destructive underline py-3 -my-3 px-1">{t("Admin.Common.delete")}</button>
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => void save()} disabled={saving || !draft.name.trim() || draft.lines.length === 0} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
              {saving ? t("Admin.Common.saving") : t("Admin.Bundles.save")}
            </button>
            <button type="button" onClick={() => setDraft(null)} disabled={saving} className="rounded-lg bg-muted px-3 py-2 text-sm disabled:opacity-50">{t("Admin.Bundles.cancel")}</button>
          </div>
        </section>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground py-6">{t("Admin.Common.loading")}</p>
      ) : !loadError && bundles.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center border border-dashed border-border rounded-xl">{t("Admin.Common.noResults")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {bundles.map((b) => (
            <li key={b.id} className={`flex items-center gap-3 py-3 ${b.is_active ? "" : "opacity-50"}`}>
              <div className="flex-1">
                <p className="font-medium">{b.name}{b.bundle_price !== null && ` · ${Number(b.bundle_price).toFixed(2)} AZN`}</p>
                <p className="text-sm text-muted-foreground">{b.bundle_lines.map((l) => `${bundleLineLabel(l, locale)} × ${l.quantity}`).join(", ")}</p>
              </div>
              <button type="button" className="text-sm underline py-3 -my-3 px-1" onClick={() => {
                setError(null);
                setDraft({
                  id: b.id, name: b.name, price: b.bundle_price === null ? "" : String(b.bundle_price),
                  lines: b.bundle_lines.map((l) => ({ variant_id: l.variant_id, label: bundleLineLabel(l, locale, l.variant_id), quantity: l.quantity })),
                });
              }}>{t("Admin.Bundles.edit")}</button>
              {b.is_active ? (
                <button type="button" disabled={busyId === b.id} className="text-sm text-destructive underline py-3 -my-3 px-1 disabled:opacity-50" onClick={() => deactivate(b)}>{t("Admin.Bundles.deactivate")}</button>
              ) : (
                <button type="button" disabled={busyId === b.id} className="text-sm text-primary underline py-3 -my-3 px-1 disabled:opacity-50" onClick={() => void activate(b)}>{t("Admin.Bundles.activate")}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(p) => buildAdminListHref("/admin/bundles", rawSearch, { page: p })}
      />
      {picker && <VariantPicker items={picker} onPick={addLine} onClose={() => setPicker(null)} />}
      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Common.confirm")} cancelLabel={t("Admin.Common.cancel")} />
    </div>
  );
}
