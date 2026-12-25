import { Fragment, useCallback, useRef, useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Plus } from "lucide-react";
import { useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { selectCategoriesWithCounts } from "@/lib/queries/admin-reads";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { useRevealOnOpen } from "@/lib/hooks/useRevealOnOpen";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { buildCategoryTree, categoryTitle, moveInOrder, moveTargets, type CategoryNode, type CategoryRow } from "./categories/category-tree";
import { CategoryForm, EMPTY_CATEGORY_FORM, type CategoryFormState } from "./categories/CategoryForm";
import { CategoryRows, type RowHandlers } from "./categories/CategoryRows";
import { checkCategoryForm, categorySaveIssue } from "./categories/category-save";
import { useUncategorizedCount } from "./categories/useUncategorizedCount";
import { useRevealSavedCategory } from "./categories/useRevealSavedCategory";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
const PAGE_SIZE = 25;
const ISSUE_TEXT = {
  titleRequired: "Admin.Categories.titleRequired",
  slugRequired: "Admin.Categories.slugRequired",
  slugInvalid: "Admin.Categories.slugInvalid",
  slugTaken: "Admin.Categories.slugTaken",
} as const;

function matches(node: CategoryNode, q: string, locale: string): boolean {
  return categoryTitle(node.category_translations, locale, "").toLowerCase().includes(q) || node.slug.toLowerCase().includes(q);
}

export default function AdminCategoriesPage() {
  const { t, locale } = useI18n();
  const { can } = useAdminRole();
  // #541: DELETE /admin/categories/:id and image upload (POST /admin/upload) need products.manage.
  const managesProducts = can("products.manage");
  const untitled = t("Admin.Products.untitled");
  const rawSearch = useSearch();
  const [actionError, setActionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const formReveal = useRevealOnOpen<HTMLDivElement>();
  const [editing, setEditing] = useState<CategoryNode | null>(null);
  const [form, setForm] = useState<CategoryFormState>(EMPTY_CATEGORY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<CategoryNode | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [reloads, setReloads] = useState(0);
  const allRoots = useRef<CategoryNode[]>([]);
  const searching = useRef(false);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const { data, error } = await selectCategoriesWithCounts(createClient());
      if (error) throw new Error(error.message || "Failed to load categories");
      const roots = buildCategoryTree((data ?? []) as CategoryRow[]);
      allRoots.current = roots;
      const q = args.search.trim().toLowerCase();
      searching.current = q.length > 0;
      const filtered = q ? roots.filter((c) => matches(c, q, locale) || c.subcategories.some((s) => matches(s, q, locale))) : roots;
      return { rows: filtered.slice(args.offset, args.offset + args.limit), count: filtered.length };
    },
    [locale],
  );

  const { rows: categories, loading, error: loadError, refetch, page, setPage, totalPages, search, searchInput, setSearchInput } =
    useAdminList<CategoryNode>({ fetcher, basePath: "/admin/categories", pageSize: PAGE_SIZE });
  const revealSaved = useRevealSavedCategory({
    roots: allRoots, rows: categories, search, clearSearch: () => setSearchInput(""), page, setPage, pageSize: PAGE_SIZE,
  });
  const uncategorized = useUncategorizedCount(reloads);
  const load = async () => { await refetch(); setReloads((n) => n + 1); };
  const fail = (err: unknown) => setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));

  const openForm = (node: CategoryNode | null, parentId: string | null) => {
    setEditing(node);
    setForm(node
      ? {
          slug: node.slug,
          icon_url: node.icon_url ?? "",
          parent_id: node.parent_id,
          is_active: node.is_active,
          translations: EMPTY_CATEGORY_FORM.translations.map(({ lang_code }) => ({
            lang_code,
            title: node.category_translations.find((tr) => tr.lang_code === lang_code)?.title ?? "",
          })),
        }
      : { ...EMPTY_CATEGORY_FORM, parent_id: parentId });
    setFormError(null);
    setShowForm(true);
    formReveal.reveal();
  };

  const handleSave = async () => {
    setFormError(null);
    const translations = form.translations.map((tr) => ({ ...tr, title: tr.title.trim() })).filter((tr) => tr.title.length > 0);
    const { slug, issue } = checkCategoryForm(form, editing !== null);
    if (issue) {
      setFormError(t(ISSUE_TEXT[issue]));
      return;
    }
    if (slug !== form.slug.trim()) setForm((f) => ({ ...f, slug }));
    setSaving(true);
    const body = { slug, icon_url: form.icon_url.trim() || null, parent_id: form.parent_id ?? null, translations, is_active: form.is_active };
    try {
      if (editing) {
        await adminJson(apiUrl(`/admin/categories/${editing.id}`), { method: "PATCH", body: JSON.stringify(body) });
        revealSaved(editing.id);
      } else {
        const created = await adminJson<{ id: string }>(apiUrl("/admin/categories"), { method: "POST", body: JSON.stringify(body) });
        revealSaved(created.id);
      }
      setShowForm(false);
      await load();
    } catch (err) {
      const known = categorySaveIssue(err);
      setFormError(known ? t(ISSUE_TEXT[known]) : t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  const handlers: RowHandlers = {
    canReorder: !searching.current,
    canDelete: managesProducts,
    onMove: async (node, siblings, dir) => {
      // The RPC needs every sibling, so a main category's order uses the whole list, not this page.
      const list = node.parent_id ? siblings : allRoots.current;
      const ids = moveInOrder(list.map((n) => n.id), node.id, dir);
      if (!ids) return;
      setActionError(null);
      try {
        await adminJson(apiUrl("/admin/categories/reorder"), { method: "PUT", body: JSON.stringify({ parent_id: node.parent_id, ids }) });
        await load();
      } catch (err) { fail(err); }
    },
    // PATCH keeps the fields it is not sent (icon, parent, names), so the slug and the new status are enough.
    onToggle: async (node) => {
      setActionError(null);
      try {
        await adminJson(apiUrl(`/admin/categories/${node.id}`), { method: "PATCH", body: JSON.stringify({ slug: node.slug, is_active: !node.is_active }) });
        await load();
      } catch (err) { fail(err); }
    },
    onAddSub: (node) => openForm(null, node.id),
    onEdit: (node) => openForm(node, node.parent_id),
    onDelete: (node) => { setMoveTo(""); setDeleting(node); },
  };

  const confirmDelete = async () => {
    const node = deleting;
    setDeleting(null);
    if (!node) return;
    setActionError(null);
    try {
      const body = node.ownCount > 0 ? { move_to: moveTo } : {};
      await adminJson(apiUrl(`/admin/categories/${node.id}`), { method: "DELETE", body: JSON.stringify(body) });
      await load();
    } catch (err) { fail(err); }
  };

  const parentName = form.parent_id
    ? categoryTitle(allRoots.current.find((c) => c.id === form.parent_id)?.category_translations ?? [], locale, untitled)
    : null;
  const deletingTitle = deleting ? categoryTitle(deleting.category_translations, locale, untitled) : "";
  const deleteMessage = deleting
    ? (deleting.subcategories.length > 0
        ? t("Admin.Categories.deleteConfirmWithSubs").replace("{count}", String(deleting.subcategories.length))
        : t("Admin.Categories.deleteConfirm")).replace("{name}", deletingTitle)
    : "";
  const needsTarget = (deleting?.ownCount ?? 0) > 0;

  if (loading && categories.length === 0) return <div className="text-muted-foreground text-sm">{t("Admin.Common.loading")}</div>;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Categories.title")}
        actions={
          <>
            <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
            <button onClick={() => openForm(null, null)} className={dButtonVariants()}>
              <Plus size={16} /> {t("Admin.Categories.newCategory")}
            </button>
          </>
        }
      />

      {uncategorized !== null && uncategorized > 0 && (
        <p className="text-sm bg-warning/10 border border-warning/30 rounded-xl px-4 py-3">
          {t("Admin.Categories.uncategorized").replace("{count}", String(uncategorized))}
        </p>
      )}

      {loadError && (
        <Notice
          tone="danger"
          action={<button type="button" onClick={() => void load()} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}
        >
          {loadError.message}
        </Notice>
      )}

      {actionError && (
        <Notice tone="danger" onDismiss={() => setActionError(null)}>{actionError}</Notice>
      )}

      {showForm && (
        <div ref={formReveal.ref} className="scroll-mt-20">
          <CategoryForm
            key={editing?.id ?? (form.parent_id ? `sub-${form.parent_id}` : "new")}
            form={form}
            setForm={setForm}
            editing={editing !== null}
            parentName={parentName}
            canUpload={managesProducts}
            error={formError}
            saving={saving}
            onSave={handleSave}
            onClose={() => { setShowForm(false); setFormError(null); }}
          />
        </div>
      )}

      {(!loadError || categories.length > 0) && (
        <div className="overflow-hidden border-t border-border">
          <div className="overflow-x-auto">
            <table className="admin-cards w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="text-left px-4 py-3 font-medium">{t("Admin.Categories.columnName")}</th>
                  <th className="text-right px-4 py-3 font-medium">{t("Admin.Categories.columnProducts")}</th>
                  <th className="admin-col-secondary text-left px-4 py-3 font-medium">{t("Admin.Categories.columnSlug")}</th>
                  <th className="text-left px-4 py-3 font-medium">{t("Admin.Categories.columnStatus")}</th>
                  <th className="text-right px-4 py-3 font-medium">{t("Admin.Categories.columnActions")}</th>
                </tr>
              </thead>
              <tbody>
                {categories.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">{t("Admin.Categories.emptyState")}</td></tr>
                ) : categories.map((cat) => (
                  <Fragment key={cat.id}>
                    <CategoryRows node={cat} siblings={allRoots.current} index={allRoots.current.findIndex((r) => r.id === cat.id)} h={handlers} />
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} buildHref={(p) => buildAdminListHref("/admin/categories", rawSearch, { page: p })} />

      <ConfirmDialog open={deleting !== null} title={t("Admin.Categories.deleteCategory")} message={deleteMessage}
        confirmLabel={t("Admin.Categories.confirmDelete")} cancelLabel={t("Admin.Common.cancel")} destructive
        confirmDisabled={needsTarget && !moveTo} onConfirm={() => void confirmDelete()} onCancel={() => setDeleting(null)}>
        {deleting && needsTarget && (
          <div className="space-y-2 text-sm">
            <p>{t("Admin.Categories.deleteMoveProducts").replace("{products}", String(deleting.ownCount))}</p>
            <label className="block">
              <span className="block text-xs text-muted-foreground mb-1">{t("Admin.Categories.moveProductsTo")}</span>
              <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className={cn(controlVariantsD(), "w-full")}>
                <option value="">{t("Admin.Categories.chooseCategory")}</option>
                {moveTargets(allRoots.current, deleting.id).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parent_id
                      ? `${categoryTitle(allRoots.current.find((r) => r.id === c.parent_id)?.category_translations ?? [], locale, untitled)} > ${categoryTitle(c.category_translations, locale, untitled)}`
                      : categoryTitle(c.category_translations, locale, untitled)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
