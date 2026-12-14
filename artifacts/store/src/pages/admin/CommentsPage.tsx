import { useCallback, useEffect, useState } from "react";
import { CheckCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SellPageHeader } from "@/components/admin/sell-ui/SellPageHeader";
import { SlidingTabs } from "@/components/admin/sell-ui/SlidingTabs";
import { BUTTON_ACCENT } from "@/components/admin/sell-ui/panel-classes";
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

  if (loading && listRows.length === 0 && shownTab === tab) return <div role="status" className="text-sm text-muted-foreground">{t("Admin.Common.loading")}</div>;

  return (
    <div className="max-w-4xl space-y-5 md:space-y-6">
      <SellPageHeader
        title={t("Admin.Comments.title")}
        subtitle={t("Admin.SellUi.reviewsSubtitle")}
        actions={tab === "pending" && selected.size > 0 ? (
          <button type="button" disabled={bulkApproving} onClick={approveSelected} className={cn(BUTTON_ACCENT, "d-pop")}>
            <CheckCircle size={16} aria-hidden="true" />
            {t("Admin.Comments.approveSelected").replace("{count}", String(selected.size))}
          </button>
        ) : undefined}
      />
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <SlidingTabs asTabs ariaLabel={t("Admin.Comments.title")} active={tab} className="md:flex-1"
          items={TABS.map((id) => ({ key: id, label: t(TAB_LABEL[id]), onSelect: () => switchTab(id) }))} />
        <div className="md:w-72"><SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} /></div>
      </div>
      {error && (
        <div role="alert" className="d-fade flex items-center justify-between gap-4 rounded-[10px] bg-destructive/10 py-1 pl-4 pr-1 text-sm text-destructive">
          <span>{error}</span>
          <div className="flex items-center gap-3 shrink-0">
            {loadFailed && <button type="button" onClick={refetch} className="inline-flex min-h-11 items-center rounded-[10px] px-3 text-sm font-medium underline-offset-2 hover:underline md:min-h-9">{t("Admin.Common.retry")}</button>}
            <button type="button" onClick={() => setActionError("")} aria-label={t("Admin.Common.close")} className="inline-flex size-11 items-center justify-center rounded-[10px] hover:bg-destructive/10 md:size-9"><X className="size-4" aria-hidden="true" /></button>
          </div>
        </div>
      )}
      {shownTab !== tab && !loadFailed && <p role="status" className="text-sm text-muted-foreground">{t("Admin.Common.loading")}</p>}
      {shownTab === tab && (!loadFailed || comments.length > 0) && (
        <section>
          <h2 className="mb-3 text-sm font-medium text-muted-foreground"><span className="tabular">{`${t(TAB_LABEL[tab])} (${total})`}</span></h2>
          {comments.length === 0 ? (
            <p className="rounded-2xl bg-muted px-4 py-10 text-center text-sm text-muted-foreground">{t(tab === "pending" ? "Admin.Comments.emptyPending" : "Admin.Comments.emptyApproved")}</p>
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
