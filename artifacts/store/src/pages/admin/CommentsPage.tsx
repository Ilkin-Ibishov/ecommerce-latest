import { useCallback, useState } from "react";
import { CheckCircle, XCircle, Trash2 } from "lucide-react";
import { useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { getTranslatedField } from "@/lib/utils";
import { escapeIlike } from "@/lib/queries/postgrest";
import { formatDate } from "@/lib/format-date";

const PAGE_SIZE = 25;

export default function AdminCommentsPage() {
  const { t } = useI18n();
  const rawSearch = useSearch();
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved">("all");
  const [actionError, setActionError] = useState("");
  const [selectedComments, setSelectedComments] = useState<Set<string>>(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const supabase = createClient();
      let query: any = supabase
        .from("comments")
        .select("*, users(full_name, phone), products(slug, product_translations(lang_code, title))", {
          count: "exact",
        });
      if (statusFilter !== "all" && typeof query.eq === "function") {
        query = query.eq("approved", statusFilter === "approved");
      }
      if (args.search.trim() && typeof query.ilike === "function") {
        query = query.ilike("content", `%${escapeIlike(args.search.trim())}%`);
      }
      query = query.order("created_at", { ascending: false });
      if (typeof query.order === "function" && typeof query.range === "function") {
        query = query.order("id", { ascending: false }).range(args.offset, args.offset + args.limit - 1);
      }
      const { data, count, error: loadErr } = await query;
      if (loadErr) {
        throw new Error(loadErr.message || "Failed to load comments");
      }
      const list = data ?? [];
      return {
        rows: list,
        count: typeof count === "number" ? count : list.length,
      };
    },
    [statusFilter],
  );

  const {
    rows: comments,
    loading,
    error: listError,
    refetch: loadComments,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<any>({
    fetcher,
    basePath: "/admin/comments",
    pageSize: PAGE_SIZE,
    deps: [statusFilter],
  });

  const loadFailed = Boolean(listError);
  const error = actionError || listError?.message || "";

  const approve = async (id: string, approved: boolean) => {
    setActionError("");
    try {
      await adminJson(apiUrl(`/admin/comments/${id}`), {
        method: "PATCH",
        body: JSON.stringify({ approved }),
      });
      loadComments();
      if (approved) {
        setSelectedComments((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : t("Admin.Common.error"));
    }
  };

  const remove = async (id: string) => {
    setActionError("");
    try {
      await adminJson(apiUrl(`/admin/comments/${id}`), { method: "DELETE" });
      loadComments();
      setSelectedComments((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : t("Admin.Common.error"));
    }
  };

  const handleBulkApprove = async () => {
    if (bulkApproving || selectedComments.size === 0) return;
    setActionError("");
    setBulkApproving(true);
    const ids = [...selectedComments];
    const succeeded = new Set<string>();
    let firstError = "";
    try {
      for (const id of ids) {
        try {
          await adminJson(apiUrl(`/admin/comments/${id}`), {
            method: "PATCH",
            body: JSON.stringify({ approved: true }),
          });
          succeeded.add(id);
        } catch (e: unknown) {
          if (!firstError) {
            firstError = e instanceof Error ? e.message : t("Admin.Common.error");
          }
        }
      }
      if (succeeded.size > 0) {
        loadComments();
        setSelectedComments((prev) => {
          const next = new Set(prev);
          for (const id of succeeded) next.delete(id);
          return next;
        });
      }
      if (firstError) {
        setActionError(firstError);
      }
    } finally {
      setBulkApproving(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedComments((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pending = comments.filter((c) => !c.approved);
  const approved = comments.filter((c) => c.approved);

  if (loading && comments.length === 0) return <div className="text-muted-foreground">{t("Admin.Common.loading")}</div>;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Comments.title")}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
          <div className="flex gap-1 border border-border rounded-lg p-1 bg-muted/20">
            {(["all", "pending", "approved"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1 text-xs rounded-md font-medium transition ${
                  statusFilter === tab
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab === "all"
                  ? t("Admin.Orders.statusAll")
                  : tab === "pending"
                    ? t("Admin.Comments.tabPending")
                    : t("Admin.Comments.tabApproved")}
              </button>
            ))}
          </div>
          {selectedComments.size > 0 && (
            <button
              type="button"
              disabled={bulkApproving}
              onClick={handleBulkApprove}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-green-500 text-white text-sm font-medium hover:bg-green-600 transition disabled:opacity-50"
            >
              <CheckCircle size={14} />
              {t("Admin.Comments.approveSelected").replace("{count}", String(selectedComments.size))}
            </button>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-4">
          <span>{error}</span>
          <div className="flex items-center gap-3 shrink-0">
            {loadFailed && (
              <button type="button" onClick={loadComments} className="text-xs underline">
                {t("Admin.Common.retry")}
              </button>
            )}
            <button type="button" onClick={() => setActionError("")} className="text-xs underline">✕</button>
          </div>
        </div>
      )}
      {(!loadFailed || comments.length > 0) && (
        <>
          {statusFilter !== "approved" && (
            <Section
              title={`${t("Admin.Comments.tabPending")} (${pending.length})`}
              comments={pending}
              onApprove={approve}
              onDelete={(id) => setDeleteTarget(id)}
              selectedComments={selectedComments}
              onToggleSelect={toggleSelect}
              showCheckboxes
              emptyMessage={t("Admin.Comments.emptyPending")}
              approveTitle={t("Admin.Comments.approve")}
              unapproveTitle={t("Admin.Comments.unapprove")}
              deleteTitle={t("Admin.Comments.delete")}
              anonymousLabel={t("Admin.Comments.anonymous")}
              unknownProductLabel={t("Admin.Comments.unknownProduct")}
            />
          )}
          {statusFilter !== "pending" && (
            <Section
              title={`${t("Admin.Comments.tabApproved")} (${approved.length})`}
              comments={approved}
              onApprove={approve}
              onDelete={(id) => setDeleteTarget(id)}
              emptyMessage={t("Admin.Comments.emptyApproved")}
              approveTitle={t("Admin.Comments.approve")}
              unapproveTitle={t("Admin.Comments.unapprove")}
              deleteTitle={t("Admin.Comments.delete")}
              anonymousLabel={t("Admin.Comments.anonymous")}
              unknownProductLabel={t("Admin.Comments.unknownProduct")}
            />
          )}
          <Pagination
            page={page}
            totalPages={totalPages}
            buildHref={(p) => buildAdminListHref("/admin/comments", rawSearch, { page: p })}
          />
        </>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("Admin.Comments.deleteTitle")}
        message={t("Admin.Comments.deleteMessage")}
        confirmLabel={t("Admin.Comments.delete")}
        cancelLabel={t("Admin.Common.cancel")}
        destructive
        onConfirm={() => {
          if (deleteTarget) remove(deleteTarget);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function Section({ title, comments, onApprove, onDelete, selectedComments, onToggleSelect, showCheckboxes, emptyMessage, approveTitle, unapproveTitle, deleteTitle, anonymousLabel, unknownProductLabel }: {
  title: string; comments: any[];
  onApprove: (id: string, approved: boolean) => void;
  onDelete: (id: string) => void;
  selectedComments?: Set<string>;
  onToggleSelect?: (id: string) => void;
  showCheckboxes?: boolean;
  emptyMessage?: string;
  approveTitle?: string;
  unapproveTitle?: string;
  deleteTitle?: string;
  anonymousLabel?: string;
  unknownProductLabel?: string;
}) {
  const { t, locale } = useI18n();
  return (
    <div>
      <h2 className="font-semibold mb-3">{title}</h2>
      {comments.length === 0 ? (
        <p className="text-muted-foreground text-sm">{emptyMessage ?? t("Admin.Common.noResults")}</p>
      ) : (
        <div className="space-y-3">
          {comments.map((c) => {
            const productTitle = getTranslatedField(c.products?.product_translations as any[], locale, "title", c.products?.slug ?? (unknownProductLabel ?? ""));
            return (
              <div key={c.id} className="bg-card border border-border rounded-xl p-4 flex gap-4">
                {showCheckboxes && onToggleSelect && (
                  <div className="flex items-center">
                    <input
                      type="checkbox"
                      checked={selectedComments?.has(c.id) ?? false}
                      onChange={() => onToggleSelect(c.id)}
                      aria-label={`${c.users?.full_name ?? (anonymousLabel ?? "Anonymous")} — ${productTitle}`}
                      className="w-4 h-4 rounded border-border accent-green-500 cursor-pointer"
                    />
                  </div>
                )}
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-sm font-medium">{c.users?.full_name ?? (anonymousLabel ?? "Anonymous")}</span>
                    <span className="text-xs text-muted-foreground">·</span>
                    <span className="text-xs text-muted-foreground">{productTitle}</span>
                    <span className="text-xs text-muted-foreground">·</span>
                    <span className="text-xs text-muted-foreground">{formatDate(c.created_at)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{c.content}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!c.approved ? (
                    <button type="button" onClick={() => onApprove(c.id, true)} className="p-1.5 rounded hover:bg-green-500/20 text-muted-foreground hover:text-green-400 transition" title={approveTitle ?? "Approve"} aria-label={approveTitle ?? "Approve"}>
                      <CheckCircle size={16} aria-hidden="true" />
                    </button>
                  ) : (
                    <button type="button" onClick={() => onApprove(c.id, false)} className="p-1.5 rounded hover:bg-yellow-500/20 text-muted-foreground hover:text-yellow-400 transition" title={unapproveTitle ?? "Unapprove"} aria-label={unapproveTitle ?? "Unapprove"}>
                      <XCircle size={16} aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" onClick={() => onDelete(c.id)} className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition" title={deleteTitle ?? "Delete"} aria-label={deleteTitle ?? "Delete"}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
