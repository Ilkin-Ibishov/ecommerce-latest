import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useEffect, useState, useRef, useCallback } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Link } from "wouter";
import { Plus, Pencil, Trash2, FileText } from "lucide-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { getTranslatedField } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
interface PageTranslation {
  id: string;
  locale: string;
  title: string;
}

interface PageItem {
  id: string;
  slug: string;
  is_system: boolean;
  published: boolean;
  show_in_header: boolean;
  show_in_footer: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  page_translations: PageTranslation[];
}


export default function PagesPage() {
  const { t, locale } = useI18n();
  // #541: the list needs storefront.view; every change storefront.manage.
  const canManage = useAdminRole().can("storefront.manage");
  const getTitle = (translations: PageTranslation[]): string =>
    getTranslatedField(translations as unknown as Record<string, unknown>[], locale, "title", t("Admin.Products.untitled"));
  const [pages, setPages] = useState<PageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const sortTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const { confirm, dialogProps } = useConfirm();

  const load = async () => {
    try {
      const data = await adminJson<PageItem[]>(apiUrl("/admin/pages"));
      setPages(data ?? []);
    } catch (err: any) {
      toast({ title: t("Admin.Common.error"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => {
      // Cleanup debounce timers on unmount
      sortTimers.current.forEach((timer) => clearTimeout(timer));
    };
  }, []);

  const handleTogglePublished = async (page: PageItem) => {
    const newValue = !page.published;
    // Optimistic update
    setPages((prev) =>
      prev.map((p) => (p.id === page.id ? { ...p, published: newValue } : p))
    );
    try {
      await adminJson<PageItem>(apiUrl(`/admin/pages/${page.id}`), {
        method: "PATCH",
        body: JSON.stringify({ published: newValue }),
      });
      toast({
        title: t("Admin.Pages.updated"),
        description: `"${getTitle(page.page_translations)}" ${newValue ? t("Admin.Pages.publishedStatus") : t("Admin.Pages.unpublishedStatus")}.`,
      });
    } catch (err: any) {
      // Revert optimistic update
      setPages((prev) =>
        prev.map((p) => (p.id === page.id ? { ...p, published: !newValue } : p))
      );
      toast({ title: t("Admin.Common.error"), description: err.message, variant: "destructive" });
    }
  };

  const handleSortOrderChange = useCallback((page: PageItem, value: string) => {
    const numValue = parseInt(value, 10);
    if (isNaN(numValue) || numValue < 0 || numValue > 999) return;

    // Update local state immediately
    setPages((prev) =>
      prev.map((p) => (p.id === page.id ? { ...p, sort_order: numValue } : p))
    );

    // Debounce the API call (persist within 2 seconds)
    const existing = sortTimers.current.get(page.id);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(async () => {
      sortTimers.current.delete(page.id);
      try {
        await adminJson<PageItem>(apiUrl(`/admin/pages/${page.id}`), {
          method: "PATCH",
          body: JSON.stringify({ sort_order: numValue }),
        });
        toast({ title: t("Admin.Pages.sortOrderUpdated"), description: `"${getTitle(page.page_translations)}" → ${numValue}` });
      } catch (err: any) {
        toast({ title: t("Admin.Common.error"), description: err.message, variant: "destructive" });
      }
    }, 1500);

    sortTimers.current.set(page.id, timer);
  }, []);

  const handleDelete = (page: PageItem) => {
    confirm({
      title: t("Admin.Pages.deleteTitle"),
      message: t("Admin.Pages.deleteMessage").replace("{title}", getTitle(page.page_translations)),
      destructive: true,
      onConfirm: async () => {
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/pages/${page.id}`), { method: "DELETE" });
          toast({ title: t("Admin.Common.delete"), description: `"${getTitle(page.page_translations)}" ${t("Admin.Pages.deleted")}` });
          await load();
        } catch (err: any) {
          toast({ title: t("Admin.Common.error"), description: err.message, variant: "destructive" });
        }
      },
    });
  };

  if (loading) {
    return <div className="text-muted-foreground text-sm">{t("Admin.Common.loading")}</div>;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Pages.title")}
        actions={canManage && (
          <Link
            href="/admin/pages/new/edit"
            className={dButtonVariants()}
          >
            <Plus size={16} /> {t("Admin.Pages.createPage")}
          </Link>
        )}
      />

      {/* Table */}
      {pages.length === 0 ? (
        <EmptyState variant="muted" icon={FileText} message={t("Admin.Pages.emptyState")} />
      ) : (
        <div className="overflow-hidden border-t border-border">
          <div tabIndex={0} role="region" aria-label={t("Admin.Pages.title")} className="overflow-x-auto">
            <table className="admin-cards w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="text-left px-4 py-3 font-medium">{t("Admin.Pages.colTitle")}</th>
                  <th className="text-left px-4 py-3 font-medium">{t("Admin.Pages.colSlug")}</th>
                  <th className="text-center px-4 py-3 font-medium">{t("Admin.Pages.colPublished")}</th>
                  <th className="text-center px-4 py-3 font-medium">{t("Admin.Pages.colHeader")}</th>
                  <th className="text-center px-4 py-3 font-medium">{t("Admin.Pages.colFooter")}</th>
                  <th className="text-center px-4 py-3 font-medium">{t("Admin.Pages.colOrder")}</th>
                  <th className="text-right px-4 py-3 font-medium">{t("Admin.Pages.colActions")}</th>
                </tr>
              </thead>
              <tbody>
                {pages.map((page) => {
                  const title = getTitle(page.page_translations);
                  return (
                    <tr
                      key={page.id}
                      className="border-b border-border/50 hover:bg-muted/20 transition"
                    >
                      {/* Title + System badge */}
                      <td data-label={t("Admin.Pages.colTitle")} className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{title}</span>
                          {page.is_system && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-secondary text-foreground border border-border">
                              {t("Admin.Pages.system")}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Slug */}
                      <td data-label={t("Admin.Pages.colSlug")} className="px-4 py-3 text-muted-foreground font-mono text-xs">
                        /{page.slug}
                      </td>

                      {/* Published toggle */}
                      <td data-label={t("Admin.Pages.colPublished")} className="px-4 py-3 text-center">
                        <button
                          onClick={() => handleTogglePublished(page)}
                          disabled={!canManage}
                          role="switch"
                          aria-checked={page.published}
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                            page.published ? "bg-foreground" : "bg-muted-foreground/30"
                          }`}
                          aria-label={t("Admin.Pages.togglePublished").replace("{title}", title)}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                              page.published ? "translate-x-[18px]" : "translate-x-[3px]"
                            }`}
                          />
                        </button>
                      </td>

                      {/* Show in Header */}
                      <td data-label={t("Admin.Pages.colHeader")} className="admin-col-secondary px-4 py-3 text-center">
                        <span
                          className={`inline-block w-2 h-2 rounded-full ${
                            page.show_in_header ? "bg-foreground" : "bg-muted-foreground/30"
                          }`}
                        />
                      </td>

                      {/* Show in Footer */}
                      <td data-label={t("Admin.Pages.colFooter")} className="admin-col-secondary px-4 py-3 text-center">
                        <span
                          className={`inline-block w-2 h-2 rounded-full ${
                            page.show_in_footer ? "bg-foreground" : "bg-muted-foreground/30"
                          }`}
                        />
                      </td>

                      {/* Sort Order (editable) */}
                      <td data-label={t("Admin.Pages.colOrder")} className="px-4 py-3 text-center">
                        <input
                          type="number"
                          min={0}
                          max={999}
                          value={page.sort_order}
                          onChange={(e) => handleSortOrderChange(page, e.target.value)}
                          disabled={!canManage}
                          className="min-h-11 w-16 text-center px-2 py-1 rounded border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring md:min-h-8"
                        />
                      </td>

                      {/* Actions */}
                      <td data-label="" className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/admin/pages/${page.id}/edit`}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition md:min-h-8 md:min-w-8"
                            title={t("Admin.Common.edit")}
                            aria-label={t("Admin.Common.edit")}
                          >
                            <Pencil size={14} />
                          </Link>
                          {canManage && !page.is_system && (
                            <button
                              onClick={() => handleDelete(page)}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition md:min-h-8 md:min-w-8"
                              title={t("Admin.Common.delete")}
                              aria-label={t("Admin.Common.delete")}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Common.delete")} cancelLabel={t("Admin.Common.cancel")} />
    </div>
  );
}
