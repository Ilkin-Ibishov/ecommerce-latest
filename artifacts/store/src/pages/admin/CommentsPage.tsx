import { useCallback, useEffect, useState } from "react";
import { CheckCircle } from "lucide-react";
import { useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { CommentRow, type AdminCommentRow, type CommentTab } from "./comments/CommentRow";

// S12c: reviews are read through GET /admin/comments (the API's page size), so sellers see waiting reviews too.
const PAGE_SIZE = 50;
const TABS: CommentTab[] = ["pending", "approved", "hidden"];
const TAB_LABEL: Record<CommentTab, string> = {
  pending: "Admin.Comments.tabPending",
  approved: "Admin.Comments.tabApproved",
  hidden: "Admin.Comments.tabHidden",
};

export default function AdminCommentsPage() {
  const { t } = useI18n();
  const { isAdmin } = useAdminRole();
  const rawSearch = useSearch();
  const [tab, setTab] = useState<CommentTab>("pending");
  // The tab whose rows are on screen; until the new tab's first answer comes, the old rows are not shown under it.
  const [shownTab, setShownTab] = useState<CommentTab>("pending");
  const [actionError, setActionError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const params = new URLSearchParams({ status: tab, page: String(Math.floor(args.offset / PAGE_SIZE) + 1) });
      const q = args.search.trim().slice(0, 200);
      if (q) params.set("q", q);
      const res = await adminJson<{ items: AdminCommentRow[]; total: number }>(apiUrl(`/admin/comments?${params}`), { signal: args.signal });
      if (!args.signal.aborted) setShownTab(tab);
      return { rows: res.items, count: res.total };
    },
    [tab],
  );

  const { rows: listRows, count: total, loading, error: listError, refetch, page, totalPages, searchInput, setSearchInput } =
    useAdminList<AdminCommentRow>({ fetcher, basePath: "/admin/comments", pageSize: PAGE_SIZE, deps: [tab] });
  const comments = shownTab === tab ? listRows : [];

  // A new page or search shows other reviews, so a selection made before it no longer applies.
  useEffect(() => { setSelected(new Set()); }, [page, searchInput]);

  const loadFailed = Boolean(listError);
  const error = actionError || listError?.message || "";
  const unselect = (ids: Iterable<string>) =>
    setSelected((prev) => { const next = new Set(prev); for (const id of ids) next.delete(id); return next; });

  const moderate = async (id: string, approved: boolean) => {
    setActionError("");
    try {
      await adminJson(apiUrl(`/admin/comments/${id}`), { method: "PATCH", body: JSON.stringify({ approved }) });
      unselect([id]);
      refetch();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : t("Admin.Common.error"));
    }
  };

  const remove = async (id: string) => {
    setActionError("");
    try {
      await adminJson(apiUrl(`/admin/comments/${id}`), { method: "DELETE" });
      unselect([id]);
      refetch();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : t("Admin.Common.error"));
    }
  };

  const approveSelected = async () => {
    if (bulkApproving || selected.size === 0) return;
    setActionError("");
    setBulkApproving(true);
    const done: string[] = [];
    let firstError = "";
    for (const id of [...selected].filter((sid) => comments.some((c) => c.id === sid))) {
      try {
        await adminJson(apiUrl(`/admin/comments/${id}`), { method: "PATCH", body: JSON.stringify({ approved: true }) });
        done.push(id);
      } catch (e: unknown) {
        if (!firstError) firstError = e instanceof Error ? e.message : t("Admin.Common.error");
      }
    }
    if (done.length > 0) { unselect(done); refetch(); }
    if (firstError) setActionError(firstError);
    setBulkApproving(false);
  };

  const toggle = (id: string) =>
    setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const switchTab = (next: CommentTab) => { setSelected(new Set()); setTab(next); };

  if (loading && listRows.length === 0 && shownTab === tab) return <div className="text-muted-foreground">{t("Admin.Common.loading")}</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Comments.title")}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
          <div role="tablist" className="flex gap-1 border border-border rounded-lg p-1 bg-muted/20">
            {TABS.map((id) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => switchTab(id)}
                className={`px-3 py-1 text-xs rounded-md font-medium transition ${tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                {t(TAB_LABEL[id])}
              </button>
            ))}
          </div>
          {tab === "pending" && selected.size > 0 && (
            <button type="button" disabled={bulkApproving} onClick={approveSelected}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-green-500 text-white text-sm font-medium hover:bg-green-600 transition disabled:opacity-50">
              <CheckCircle size={14} />
              {t("Admin.Comments.approveSelected").replace("{count}", String(selected.size))}
            </button>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-4">
          <span>{error}</span>
          <div className="flex items-center gap-3 shrink-0">
            {loadFailed && <button type="button" onClick={refetch} className="text-xs underline">{t("Admin.Common.retry")}</button>}
            <button type="button" onClick={() => setActionError("")} className="text-xs underline">✕</button>
          </div>
        </div>
      )}
      {shownTab !== tab && !loadFailed && <p className="text-muted-foreground text-sm">{t("Admin.Common.loading")}</p>}
      {shownTab === tab && (!loadFailed || comments.length > 0) && (
        <section>
          <h2 className="font-semibold mb-3">{`${t(TAB_LABEL[tab])} (${total})`}</h2>
          {comments.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t(tab === "pending" ? "Admin.Comments.emptyPending" : "Admin.Comments.emptyApproved")}</p>
          ) : (
            <div className="space-y-3">
              {comments.map((c) => (
                <CommentRow key={c.id} comment={c} tab={tab} canDelete={isAdmin}
                  selected={selected.has(c.id)} onToggleSelect={tab === "pending" ? toggle : undefined}
                  onModerate={moderate} onDelete={setDeleteTarget} />
              ))}
            </div>
          )}
          <Pagination page={page} totalPages={totalPages}
            buildHref={(p) => buildAdminListHref("/admin/comments", rawSearch, { page: p })} />
        </section>
      )}
      <ConfirmDialog open={deleteTarget !== null} title={t("Admin.Comments.deleteTitle")} message={t("Admin.Comments.deleteMessage")}
        confirmLabel={t("Admin.Comments.delete")} cancelLabel={t("Admin.Common.cancel")} destructive
        onConfirm={() => { if (deleteTarget) void remove(deleteTarget); setDeleteTarget(null); }}
        onCancel={() => setDeleteTarget(null)} />
    </div>
  );
}
