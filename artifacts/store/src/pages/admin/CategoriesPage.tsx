import { Fragment, useCallback, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { selectCategoriesWithCounts } from "@/lib/queries/admin-reads";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { buildCategoryTree, categoryTitle, moveInOrder, moveTargets, type CategoryNode, type CategoryRow } from "./categories/category-tree";
import { CategoryForm, EMPTY_CATEGORY_FORM, type CategoryFormState } from "./categories/CategoryForm";
import { CategoryRows, type RowHandlers } from "./categories/CategoryRows";
import { useUncategorizedCount } from "./categories/useUncategorizedCount";

const PAGE_SIZE = 25;

function matches(node: CategoryNode, q: string, locale: string): boolean {
  return categoryTitle(node.category_translations, locale, "").toLowerCase().includes(q) || node.slug.toLowerCase().includes(q);
}

export default function AdminCategoriesPage() {
  const { t, locale } = useI18n();
  const { isAdmin } = useAdminRole();
  const untitled = t("Admin.Products.untitled");
  const rawSearch = useSearch();
  const [actionError, setActionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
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

  const { rows: categories, loading, error: loadError, refetch, page, totalPages, searchInput, setSearchInput } =
    useAdminList<CategoryNode>({ fetcher, basePath: "/admin/categories", pageSize: PAGE_SIZE });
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
  };

  const handleSave = async () => {
    setFormError(null);
    const slug = form.slug.trim();
    const translations = form.translations.map((tr) => ({ ...tr, title: tr.title.trim() })).filter((tr) => tr.title.length > 0);
    if (!slug || translations.length === 0) {
      setFormError(t("Admin.ProductForm.validationError"));
      return;
    }
    setSaving(true);
    const body = { slug, icon_url: form.icon_url.trim() || null, parent_id: form.parent_id ?? null, translations, is_active: form.is_active };
    try {
      if (editing) await adminJson(apiUrl(`/admin/categories/${editing.id}`), { method: "PATCH", body: JSON.stringify(body) });
      else await adminJson(apiUrl("/admin/categories"), { method: "POST", body: JSON.stringify(body) });
      setShowForm(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  const handlers: RowHandlers = {
    canReorder: !searching.current,
    canDelete: isAdmin,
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Categories.title")}</h1>
        <div className="flex items-center gap-3">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
          <button onClick={() => openForm(null, null)} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition">
            <Plus size={16} /> {t("Admin.Categories.newCategory")}
          </button>
        </div>
      </div>

      {uncategorized !== null && uncategorized > 0 && (
        <p className="text-sm bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3">
          {t("Admin.Categories.uncategorized").replace("{count}", String(uncategorized))}
        </p>
      )}

      {loadError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{loadError.message}</span>
          <button type="button" onClick={() => void load()} className="px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition">
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="text-xs font-medium underline hover:no-underline shrink-0">{t("Admin.Common.cancel")}</button>
        </div>
      )}

      {showForm && (
        <CategoryForm form={form} setForm={setForm} editing={editing !== null} parentName={parentName} error={formError}
          saving={saving} onSave={handleSave} onClose={() => { setShowForm(false); setFormError(null); }} />
      )}

      {(!loadError || categories.length > 0) && (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="text-left px-4 py-3 font-medium">{t("Admin.Categories.columnName")}</th>
                  <th className="text-right px-4 py-3 font-medium">{t("Admin.Categories.columnProducts")}</th>
                  <th className="text-left px-4 py-3 font-medium">{t("Admin.Categories.columnSlug")}</th>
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
              <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-border bg-background">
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
