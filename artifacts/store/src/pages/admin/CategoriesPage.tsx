import { Fragment, useCallback, useId, useState } from "react";
import { Plus, Pencil, Trash2, X } from "lucide-react";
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

interface SubCategory {
  id: string;
  slug: string;
  category_translations: { lang_code: string; title: string }[];
  productCount: number;
}

interface Category {
  id: string;
  slug: string;
  icon_url: string | null;
  category_translations: { lang_code: string; title: string }[];
  productCount: number;
  subcategories?: SubCategory[];
}

const LANGS = ["az", "ru", "en"];
const EMPTY_FORM = {
  slug: "",
  icon_url: "",
  parent_id: null as string | null,
  translations: LANGS.map((lang_code) => ({ lang_code, title: "" })),
};

function getTitle(translations: { lang_code: string; title: string }[], lang: string, untitled: string): string {
  return getTranslatedField(translations, lang, "title", untitled);
}

const PAGE_SIZE = 25;

export default function AdminCategoriesPage() {
  const { t, locale } = useI18n();
  const untitled = t("Admin.Products.untitled");
  const rawSearch = useSearch();
  const [actionError, setActionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Category | SubCategory | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmState, setConfirmState] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void }>({ open: false, title: "", message: "", onConfirm: () => {} });

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("categories")
        .select("*, category_translations(*), product_categories(count)")
        .order("slug");
      if (error) {
        throw new Error(error.message || "Failed to load categories");
      }
      const rows = (data ?? []) as Array<
        Omit<Category, "productCount"> & {
          parent_id?: string | null;
          product_categories?: Array<{ count?: number }>;
        }
      >;
      const byParent = new Map<string, SubCategory[]>();
      for (const row of rows) {
        const productCount = row.product_categories?.[0]?.count ?? 0;
        if (row.parent_id) {
          const list = byParent.get(row.parent_id) ?? [];
          list.push({ id: row.id, slug: row.slug, category_translations: row.category_translations, productCount });
          byParent.set(row.parent_id, list);
        }
      }
      for (const list of byParent.values()) {
        list.sort((a, b) => getTitle(a.category_translations, locale, untitled).localeCompare(getTitle(b.category_translations, locale, untitled)));
      }
      const roots: Category[] = rows
        .filter((row) => !row.parent_id)
        .map((row) => ({
          ...row,
          productCount: row.product_categories?.[0]?.count ?? 0,
          subcategories: byParent.get(row.id) ?? [],
        }))
        .sort((a, b) => getTitle(a.category_translations, locale, untitled).localeCompare(getTitle(b.category_translations, locale, untitled)));

      const q = args.search.trim().toLowerCase();
      const filtered = q
        ? roots.filter(
            (cat) =>
              getTitle(cat.category_translations, locale, untitled).toLowerCase().includes(q) ||
              cat.slug.toLowerCase().includes(q) ||
              (cat.subcategories ?? []).some(
                (sub) =>
                  getTitle(sub.category_translations, locale, untitled).toLowerCase().includes(q) ||
                  sub.slug.toLowerCase().includes(q),
              ),
          )
        : roots;

      return {
        rows: filtered.slice(args.offset, args.offset + args.limit),
        count: filtered.length,
      };
    },
    [locale, untitled],
  );

  const {
    rows: categories,
    loading,
    error: loadError,
    refetch: load,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<Category>({
    fetcher,
    basePath: "/admin/categories",
    pageSize: PAGE_SIZE,
  });

  const openNew = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  };

  const openAddSub = (parent: Category) => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, parent_id: parent.id });
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (c: Category | SubCategory, parentId?: string) => {
    setEditing(c);
    setForm({
      slug: c.slug,
      icon_url: ("icon_url" in c ? c.icon_url : null) ?? "",
      parent_id: parentId ?? null,
      translations: LANGS.map((lang_code) => ({
        lang_code,
        title: c.category_translations.find((t) => t.lang_code === lang_code)?.title ?? "",
      })),
    });
    setFormError(null);
    setShowForm(true);
  };

  const setTitle = (lang_code: string, title: string) =>
    setForm((f) => ({ ...f, translations: f.translations.map((t) => t.lang_code === lang_code ? { ...t, title } : t) }));

  const handleSave = async () => {
    setFormError(null);
    const trimmedSlug = form.slug.trim();
    const validTranslations = form.translations
      .map((tr) => ({ ...tr, title: tr.title.trim() }))
      .filter((tr) => tr.title.length > 0);
    if (!trimmedSlug || validTranslations.length === 0) {
      setFormError(t("Admin.ProductForm.validationError"));
      return;
    }
    setSaving(true);
    const body = {
      slug: trimmedSlug,
      icon_url: form.icon_url.trim() || null,
      parent_id: form.parent_id ?? null,
      translations: validTranslations,
    };
    try {
      if (editing) {
        await adminJson(apiUrl(`/admin/categories/${editing.id}`), { method: "PATCH", body: JSON.stringify(body) });
      } else {
        await adminJson(apiUrl("/admin/categories"), { method: "POST", body: JSON.stringify(body) });
      }
      setShowForm(false);
      await load(); // reload to get fresh hierarchy
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, catName: string, subCount = 0, productCount = 0) => {
    const msg = (subCount > 0
      ? t("Admin.Categories.deleteConfirmWithSubs").replace("{count}", String(subCount))
      : t("Admin.Categories.deleteConfirm")
    )
      .replace("{name}", catName)
      .replace("{products}", String(productCount));
    setConfirmState({
      open: true,
      title: t("Admin.Categories.deleteCategory"),
      message: msg,
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        setActionError(null);
        try {
          await adminJson(apiUrl(`/admin/categories/${id}`), { method: "DELETE" });
          await load();
        } catch (err) {
          setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
        }
      },
    });
  };

  const parentName = form.parent_id
    ? getTitle(categories.find((c) => c.id === form.parent_id)?.category_translations ?? [], locale, untitled)
    : null;

  if (loading && categories.length === 0) return <div className="text-muted-foreground text-sm">{t("Admin.Common.loading")}</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Categories.title")}</h1>
        <div className="flex items-center gap-3">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
          <button onClick={openNew} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition">
            <Plus size={16} /> {t("Admin.Categories.newCategory")}
          </button>
        </div>
      </div>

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
          <button type="button" onClick={() => setActionError(null)} className="text-xs font-medium underline hover:no-underline shrink-0">
            {t("Admin.Common.cancel")}
          </button>
        </div>
      )}

      {/* Create / Edit form */}
      {showForm && (
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">
              {editing ? t("Admin.Common.edit") : parentName ? t("Admin.Categories.newSubcategory") : t("Admin.Categories.newCategory")}
            </h3>
            <button type="button" onClick={() => { setShowForm(false); setFormError(null); }} aria-label={t("Admin.Common.cancel")} className="text-muted-foreground hover:text-foreground"><X size={16} aria-hidden="true" /></button>
          </div>

          {formError && (
            <p role="alert" className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}

          {/* Parent context banner for subcategories */}
          {parentName && (
            <p className="text-xs text-muted-foreground bg-muted/50 px-3 py-2 rounded-lg">
              📁 {t("Admin.Categories.parentContext")} <strong>{parentName}</strong>
            </p>
          )}

          <div className="grid grid-cols-2 gap-4">
            <F label={t("Admin.Categories.labelSlug")} value={form.slug} onChange={(v) => setForm((f) => ({ ...f, slug: v }))} placeholder={t("Admin.Categories.placeholderSlug")} />
            {/* Only root categories have icon_url */}
            {!form.parent_id && (
              <F label={t("Admin.Categories.labelIconUrl")} value={form.icon_url} onChange={(v) => setForm((f) => ({ ...f, icon_url: v }))} placeholder={t("Admin.Categories.placeholderIconUrl")} />
            )}
          </div>
          <div className="space-y-3">
            {LANGS.map((lang) => (
              <F
                key={lang}
                label={t("Admin.Categories.labelTitle").replace("{lang}", lang)}
                value={form.translations.find((tr) => tr.lang_code === lang)?.title ?? ""}
                onChange={(v) => setTitle(lang, v)}
                placeholder={t("Admin.Categories.placeholderTitle").replace("{lang}", lang)}
              />
            ))}
          </div>
          <button onClick={handleSave} disabled={saving}
            className="px-5 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
            {saving ? t("Admin.Common.saving") : t("Admin.Common.save")}
          </button>
        </div>
      )}

      {/* Categories table */}
      {(!loadError || categories.length > 0) && (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="text-left px-4 py-3 font-medium">{t("Admin.Categories.columnName")}</th>
                <th className="text-left px-4 py-3 font-medium">{t("Admin.Categories.columnSlug")}</th>
                <th className="text-right px-4 py-3 font-medium">{t("Admin.Categories.columnActions")}</th>
              </tr>
            </thead>
            <tbody>
              {categories.length === 0 ? (
                <tr><td colSpan={3} className="px-4 py-10 text-center text-muted-foreground">{t("Admin.Categories.emptyState")}</td></tr>
              ) : categories.map((cat) => {
                const subs = cat.subcategories ?? [];
                const title = getTitle(cat.category_translations, locale, untitled);
                return (
                  <Fragment key={cat.id}>
                    {/* Root category row */}
                    <tr className="border-b border-border/50 bg-muted/5 hover:bg-muted/20 transition">
                      <td className="px-4 py-3 font-semibold">
                        <div className="flex items-center gap-2">
                          {cat.icon_url && <img src={cat.icon_url} alt="" className="w-5 h-5 rounded object-cover" />}
                          {title}
                          {subs.length > 0 && (
                            <span className="text-xs text-muted-foreground font-normal">
                              ({subs.length})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground font-mono text-xs">{cat.slug}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openAddSub(cat)}
                            title={t("Admin.Categories.addSubcategory")}
                            aria-label={`${t("Admin.Categories.addSubcategory")} ${title}`}
                            className="p-1.5 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary transition"
                          >
                            <Plus size={13} aria-hidden="true" />
                          </button>
                          <button type="button" onClick={() => openEdit(cat)} aria-label={`${t("Admin.Common.edit")} ${title}`} className="p-1.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition">
                            <Pencil size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(cat.id, title, subs.length, cat.productCount)}
                            aria-label={`${t("Admin.Common.delete")} ${title}`}
                            className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Subcategory rows */}
                    {subs.map((sub) => {
                      const subTitle = getTitle(sub.category_translations, locale, untitled);
                      return (
                        <tr key={sub.id} className="border-b border-border/30 hover:bg-muted/10 transition">
                          <td className="px-4 py-2 pl-10 text-muted-foreground text-sm">
                            <span className="text-muted-foreground/40 mr-1.5">└</span>
                            {subTitle}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground font-mono text-xs">{sub.slug}</td>
                          <td className="px-4 py-2">
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" onClick={() => openEdit(sub, cat.id)} aria-label={`${t("Admin.Common.edit")} ${subTitle}`} className="p-1.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition">
                                <Pencil size={13} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(sub.id, subTitle, 0, sub.productCount)}
                                aria-label={`${t("Admin.Common.delete")} ${subTitle}`}
                                className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition"
                              >
                                <Trash2 size={13} aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(p) => buildAdminListHref("/admin/categories", rawSearch, { page: p })}
      />

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={t("Admin.Categories.confirmDelete")}
        cancelLabel={t("Admin.Common.cancel")}
        destructive={true}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}

function F({ label, value, onChange, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-muted-foreground mb-1">{label}</label>
      <input
        id={id}
        type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
    </div>
  );
}
