import { useCallback, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { GiftBoxForm } from "@/components/admin/gift-boxes/GiftBoxForm";
import { draftBody, emptyDraft, giftBoxError, money, type GiftBoxDraft, type GiftBoxRow } from "@/lib/gift-boxes";
import { dBtnSecondary } from "@/components/admin/stock-ui/d-styles";

const PAGE_SIZE = 25;

// S13 gift boxes list (AC 1-3): every seller sees the boxes and their stock; the owner also sees the average
// cost and makes new boxes. A box opens on its own page for parts, batches and breaking.
export default function GiftBoxesPage() {
  const { t } = useI18n();
  const { isAdmin: isOwner } = useAdminRole();
  const rawSearch = useSearch();
  const [, setLocation] = useLocation();
  const [draft, setDraft] = useState<GiftBoxDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetcher = useCallback(async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
    const ps = new URLSearchParams({ limit: String(args.limit), offset: String(args.offset) });
    if (args.search.trim()) ps.set("q", args.search.trim());
    const data = await adminJson<{ items?: GiftBoxRow[]; total?: number }>(
      `${apiUrl("/admin/gift-boxes")}?${ps.toString()}`, { signal: args.signal },
    );
    return { rows: Array.isArray(data?.items) ? data.items : [], count: typeof data?.total === "number" ? data.total : 0 };
  }, []);

  const { rows, loading, error: loadError, refetch, page, totalPages, searchInput, setSearchInput } =
    useAdminList<GiftBoxRow>({ fetcher, basePath: "/admin/gift-boxes", pageSize: PAGE_SIZE });

  const save = async () => {
    if (!draft || saving) return;
    setError(null);
    setSaving(true);
    try {
      const made = await adminJson<{ id: string }>(apiUrl("/admin/gift-boxes"), { method: "POST", body: JSON.stringify(draftBody(draft)) });
      setDraft(null);
      setLocation(`/admin/gift-boxes/${made.id}`);
    } catch (e) {
      setError(giftBoxError(e, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px]">{t("Admin.GiftBoxes.title")}</h1>
        <div className="flex items-center gap-3">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
          {isOwner && !draft && (
            <button type="button" onClick={() => { setError(null); setDraft({ ...emptyDraft, parts: [] }); }}
              className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">{t("Admin.GiftBoxes.new")}</button>
          )}
        </div>
      </div>

      {loadError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{loadError.message}</span>
          <button type="button" onClick={() => void refetch()} className={dBtnSecondary}>{t("Admin.Common.retry")}</button>
        </div>
      )}

      {draft && (
        <GiftBoxForm draft={draft} onChange={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} saving={saving} error={error} />
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground py-6">{t("Admin.Common.loading")}</p>
      ) : !loadError && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center border border-dashed border-border rounded-xl">{t("Admin.GiftBoxes.none")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="flex-1 min-w-48">
                <Link href={`/admin/gift-boxes/${b.id}`} className="font-medium text-brand underline">{b.name}</Link>
                <p className="text-sm text-muted-foreground">
                  {[b.sku, `${money(b.price)} AZN`, t("Admin.GiftBoxes.onHand").replace("{n}", String(b.on_hand))].filter(Boolean).join(" · ")}
                </p>
              </div>
              {b.open_batches > 0 && (
                <span className="text-sm">{t("Admin.GiftBoxes.openBatches").replace("{n}", String(b.open_batches))}</span>
              )}
              {isOwner && b.avg_cost != null && (
                <span className="text-sm text-muted-foreground">{t("Admin.GiftBoxes.avgCost").replace("{n}", money(b.avg_cost))}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} totalPages={totalPages} buildHref={(p) => buildAdminListHref("/admin/gift-boxes", rawSearch, { page: p })} />
    </div>
  );
}
