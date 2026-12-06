import { useEffect, useState, useCallback, useRef } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Save, Loader2 } from "lucide-react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import LinkExtension from "@tiptap/extension-link";
import ImageExtension from "@tiptap/extension-image";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { EditorToolbar } from "@/components/admin/page-editor/EditorToolbar";
import { ToggleSwitch } from "@/components/admin/page-editor/ToggleSwitch";

// ─── Types ────────────────────────────────────────────────────────────────────

export type Locale = "az" | "ru" | "en";

export interface PageTranslation {
  id?: string;
  locale: Locale;
  title: string;
  content: string;
  meta_title: string;
  meta_description: string;
}

interface PageData {
  id: string;
  slug: string;
  is_system: boolean;
  published: boolean;
  show_in_header: boolean;
  show_in_footer: boolean;
  sort_order: number;
  page_translations?: Array<{
    id: string;
    locale: string;
    title: string;
    content?: string | null;
    meta_title?: string | null;
    meta_description?: string | null;
  }>;
}

export const LOCALES: Locale[] = ["az", "ru", "en"];
const LOCALE_LABELS: Record<Locale, string> = { az: "Azərbaycan", ru: "Русский", en: "English" };

function createEmptyTranslations(): Record<Locale, PageTranslation> {
  return {
    az: { locale: "az", title: "", content: "", meta_title: "", meta_description: "" },
    ru: { locale: "ru", title: "", content: "", meta_title: "", meta_description: "" },
    en: { locale: "en", title: "", content: "", meta_title: "", meta_description: "" },
  };
}

function cloneTranslations(
  source: Record<Locale, PageTranslation>,
): Record<Locale, PageTranslation> {
  return {
    az: { ...source.az },
    ru: { ...source.ru },
    en: { ...source.en },
  };
}

/** Normalize TipTap's empty-document markup ("<p></p>") to an empty string. */
export function normalizeEditorHtml(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/<p>(?:\s|<br\s*\/?>)*<\/p>/gi, "").trim();
  return stripped.length === 0 ? "" : html;
}

export function isTranslationEmpty(tr: PageTranslation): boolean {
  return (
    !tr.title.trim() &&
    normalizeEditorHtml(tr.content) === "" &&
    !tr.meta_title.trim() &&
    !tr.meta_description.trim()
  );
}

export function isTranslationDirty(
  current: PageTranslation,
  initial: PageTranslation,
): boolean {
  return (
    current.title !== initial.title ||
    normalizeEditorHtml(current.content) !== normalizeEditorHtml(initial.content) ||
    current.meta_title !== initial.meta_title ||
    current.meta_description !== initial.meta_description
  );
}

const SLUG_CHAR_MAP: Record<string, string> = {
  // Azerbaijani
  ə: "e", ş: "s", ç: "c", ğ: "g", ö: "o", ü: "u", ı: "i",
  // Russian Cyrillic
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Convert a title string to a URL-friendly slug, transliterating AZ/RU characters. */
export function generateSlug(text: string): string {
  return Array.from(text.replace(/İ/g, "i").toLowerCase().trim())
    .map((ch) => SLUG_CHAR_MAP[ch] ?? ch)
    .join("")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s_-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Return every locale that changed since load and is not completely empty. */
export function getLocalesToSave(
  current: Record<Locale, PageTranslation>,
  initial: Record<Locale, PageTranslation>,
): Locale[] {
  return LOCALES.filter(
    (locale) =>
      isTranslationDirty(current[locale], initial[locale]) &&
      !isTranslationEmpty(current[locale]),
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PageEditorPage({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [, navigate] = useLocation();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState<PageData | null>(null);
  const [activeLocale, setActiveLocale] = useState<Locale>("az");

  // Per-locale translation state
  const [translations, setTranslations] = useState<Record<Locale, PageTranslation>>(
    createEmptyTranslations,
  );
  const initialTranslationsRef = useRef<Record<Locale, PageTranslation>>(
    createEmptyTranslations(),
  );
  const translationsRef = useRef<Record<Locale, PageTranslation>>(translations);
  translationsRef.current = translations;
  const activeLocaleRef = useRef<Locale>(activeLocale);
  activeLocaleRef.current = activeLocale;
  const editorHydratedRef = useRef(false);

  // Page-level metadata
  const [showInHeader, setShowInHeader] = useState(false);
  const [showInFooter, setShowInFooter] = useState(false);
  const [slug, setSlug] = useState("");
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [validationErrors, setValidationErrors] = useState<{ slug?: string; title?: string }>({});

  const isNew = pageId === "new" && !page?.id;

  // TipTap editor
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
      }),
      LinkExtension.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
      }),
      ImageExtension.configure({
        inline: false,
        allowBase64: false,
      }),
    ],
    content: "",
    editorProps: {
      attributes: {
        class: "prose prose-sm max-w-none min-h-[300px] p-4 focus:outline-none",
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (!editorHydratedRef.current) return;
      const loc = activeLocaleRef.current;
      const html = ed.getHTML();
      setTranslations((prev) => {
        if (prev[loc].content === html) return prev;
        const next: Record<Locale, PageTranslation> = {
          ...prev,
          [loc]: { ...prev[loc], content: html },
        };
        translationsRef.current = next;
        return next;
      });
    },
  });
  const editorRef = useRef(editor);
  editorRef.current = editor;

  const dirty =
    !loading &&
    !loadError &&
    (LOCALES.some((loc) => isTranslationDirty(translations[loc], initialTranslationsRef.current[loc])) ||
      (page
        ? showInHeader !== page.show_in_header || showInFooter !== page.show_in_footer
        : slug !== "" || showInHeader || showInFooter));
  const { dialogProps: unsavedDialogProps } = useUnsavedChanges(dirty);

  // ─── Load page data ───────────────────────────────────────────────────────

  const loadPage = useCallback(async () => {
    editorHydratedRef.current = false;

    if (pageId === "new") {
      const empty = createEmptyTranslations();
      initialTranslationsRef.current = cloneTranslations(empty);
      translationsRef.current = empty;
      setTranslations(empty);
      setPage(null);
      setLoadError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);

    try {
      // Single admin request returns the page (draft or published) with all full translations
      const found = await adminJson<PageData | null>(apiUrl(`/admin/pages/${pageId}`));
      if (!found || !found.id) {
        setPage(null);
        setLoadError(tRef.current("Admin.PageEditor.notFound"));
        return;
      }

      const translationMap = createEmptyTranslations();
      for (const tr of found.page_translations ?? []) {
        const locale = tr.locale as Locale;
        if (LOCALES.includes(locale)) {
          translationMap[locale] = {
            id: tr.id,
            locale,
            title: tr.title ?? "",
            content: tr.content ?? "",
            meta_title: tr.meta_title ?? "",
            meta_description: tr.meta_description ?? "",
          };
        }
      }

      initialTranslationsRef.current = cloneTranslations(translationMap);
      translationsRef.current = translationMap;
      setPage(found);
      setShowInHeader(found.show_in_header);
      setShowInFooter(found.show_in_footer);
      setSlug(found.slug);
      setTranslations(translationMap);
      if (editorRef.current) {
        editorRef.current.commands.setContent(
          translationMap[activeLocaleRef.current].content || "",
        );
        editorHydratedRef.current = true;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : tRef.current("Admin.Common.error");
      setPage(null);
      setLoadError(msg);
      toast({ title: tRef.current("Admin.Common.error"), description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [pageId]);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

  // Hydrate TipTap content once data is loaded and the editor instance is ready.
  useEffect(() => {
    if (!editor || loading || loadError || editorHydratedRef.current) return;
    if (isNew || page) {
      editor.commands.setContent(translationsRef.current[activeLocaleRef.current].content || "");
      editorHydratedRef.current = true;
    }
  }, [editor, loading, loadError, isNew, page]);

  // ─── Sync editor content on locale tab change ─────────────────────────────

  const switchLocale = useCallback(
    (newLocale: Locale) => {
      if (newLocale === activeLocale) return;

      const currentContent = editor
        ? editor.getHTML()
        : translationsRef.current[activeLocale].content;
      const nextTranslations: Record<Locale, PageTranslation> = {
        ...translationsRef.current,
        [activeLocale]: {
          ...translationsRef.current[activeLocale],
          content: currentContent,
        },
      };

      translationsRef.current = nextTranslations;
      setTranslations(nextTranslations);
      setActiveLocale(newLocale);

      if (editor) {
        editor.commands.setContent(nextTranslations[newLocale].content || "");
      }
    },
    [editor, activeLocale],
  );

  // ─── Save handler ─────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (saving || loadError || (!isNew && !page)) return;

    // Clear previous validation errors
    setValidationErrors({});

    // Capture the current editor content into translation state
    const currentContent = editor
      ? editor.getHTML()
      : translationsRef.current[activeLocale].content;
    const currentTranslations: Record<Locale, PageTranslation> = {
      ...translationsRef.current,
      [activeLocale]: { ...translationsRef.current[activeLocale], content: currentContent },
    };
    translationsRef.current = currentTranslations;
    setTranslations(currentTranslations);

    const localesToSave = getLocalesToSave(
      currentTranslations,
      initialTranslationsRef.current,
    );

    // ─── Validation (before setting saving state) ───────────────────────
    const errors: { slug?: string; title?: string } = {};
    let resolvedSlug = slug.trim();

    if (isNew) {
      // Auto-generate slug from title if still empty
      if (!resolvedSlug) {
        const candidateTitle =
          currentTranslations.az.title.trim() ||
          currentTranslations[activeLocale].title.trim() ||
          LOCALES.map((l) => currentTranslations[l].title.trim()).find(Boolean) ||
          "";
        if (candidateTitle) {
          resolvedSlug = generateSlug(candidateTitle);
          setSlug(resolvedSlug);
        }
      }

      if (!resolvedSlug) {
        errors.slug = t("Admin.PageEditor.slugRequired");
      } else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(resolvedSlug)) {
        errors.slug = t("Admin.PageEditor.slugInvalid");
      }

      if (localesToSave.length === 0) {
        errors.title = t("Admin.PageEditor.titleRequired");
      }
    }

    // Every edited non-empty locale must have a title (backend rejects empty title)
    const localeMissingTitle = localesToSave.find(
      (loc) => !currentTranslations[loc].title.trim(),
    );
    if (localeMissingTitle) {
      errors.title = t("Admin.PageEditor.titleRequired");
      if (localeMissingTitle !== activeLocale) {
        setActiveLocale(localeMissingTitle);
        if (editor) {
          editor.commands.setContent(currentTranslations[localeMissingTitle].content || "");
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      toast({
        title: t("Admin.PageEditor.validationFailed"),
        description: Object.values(errors).join(" "),
        variant: "destructive",
      });
      return;
    }

    // ─── Proceed with save ──────────────────────────────────────────────
    setSaving(true);

    try {
      // Resolve the page ID — create the page first if this is a new page
      let targetPageId = page?.id;

      if (isNew) {
        const created = await adminJson<PageData>(apiUrl("/admin/pages"), {
          method: "POST",
          body: JSON.stringify({
            slug: resolvedSlug,
            published: false,
            show_in_header: showInHeader,
            show_in_footer: showInFooter,
          }),
        });
        targetPageId = created.id;
        setPage(created);
      } else {
        // Save page-level metadata for existing pages
        await adminJson<PageData>(apiUrl(`/admin/pages/${targetPageId}`), {
          method: "PATCH",
          body: JSON.stringify({
            show_in_header: showInHeader,
            show_in_footer: showInFooter,
          }),
        });
        setPage((prev) => (prev ? { ...prev, show_in_header: showInHeader, show_in_footer: showInFooter } : prev));
      }

      // Persist every edited non-empty locale translation
      for (const locale of localesToSave) {
        const tr = currentTranslations[locale];
        await adminJson<PageTranslation>(apiUrl(`/admin/pages/${targetPageId}/translations/${locale}`), {
          method: "PUT",
          body: JSON.stringify({
            title: tr.title.trim(),
            content: normalizeEditorHtml(tr.content),
            meta_title: tr.meta_title.trim() || null,
            meta_description: tr.meta_description.trim() || null,
          }),
        });
        initialTranslationsRef.current = {
          ...initialTranslationsRef.current,
          [locale]: { ...currentTranslations[locale] },
        };
      }

      const savedLabel = (localesToSave.length > 0 ? localesToSave : [activeLocale])
        .map((l) => LOCALE_LABELS[l])
        .join(", ");

      toast({
        title: t("Admin.PageEditor.saved"),
        description: t("Admin.PageEditor.savedDescription").replace("{locale}", savedLabel),
      });

      // After creating a new page and saving its translations, navigate to its edit URL
      if (pageId === "new" && targetPageId) {
        navigate(`/admin/pages/${targetPageId}/edit`, { replace: true });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t("Admin.Common.error");
      toast({
        title: t("Admin.PageEditor.validationFailed"),
        description: msg,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // ─── Field helpers ────────────────────────────────────────────────────────

  const updateField = (field: keyof PageTranslation, value: string) => {
    setTranslations((prev) => {
      const next: Record<Locale, PageTranslation> = {
        ...prev,
        [activeLocale]: { ...prev[activeLocale], [field]: value },
      };
      translationsRef.current = next;
      return next;
    });
  };

  // ─── Loading & error states ───────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-muted-foreground" size={24} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="text-center py-20 space-y-3 text-muted-foreground">
        <p className="text-destructive font-medium">{loadError}</p>
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={loadPage}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition"
          >
            {t("Admin.Common.retry")}
          </button>
          <Link href="/admin/pages" className="text-primary underline text-sm">
            {t("Admin.PageEditor.backToPages")}
          </Link>
        </div>
      </div>
    );
  }

  if (!page && pageId !== "new") {
    return (
      <div className="text-center py-20 text-muted-foreground">
        <p>{t("Admin.PageEditor.notFound")}</p>
        <Link href="/admin/pages" className="text-primary underline mt-2 inline-block">
          {t("Admin.PageEditor.backToPages")}
        </Link>
      </div>
    );
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  const currentTranslation = translations[activeLocale];

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/pages"
            aria-label={t("Admin.PageEditor.backToPages")}
            className="p-2 rounded-lg hover:bg-muted/50 text-muted-foreground hover:text-foreground transition"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold">
              {page
                ? t("Admin.PageEditor.editPage").replace("{slug}", page.slug)
                : t("Admin.PageEditor.newPage")}
            </h1>
            {page?.is_system && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/10 text-blue-600 border border-blue-500/20 mt-1">
                {t("Admin.PageEditor.systemPage")}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          {saving ? t("Admin.Common.saving") : t("Admin.Common.save")}
        </button>
      </div>

      {/* Slug (new pages only) */}
      {isNew && (
        <div className="bg-card border border-border rounded-xl p-5">
          <label
            htmlFor="page-slug"
            className="block font-semibold text-sm mb-3 text-muted-foreground uppercase tracking-wide"
          >
            {t("Admin.PageEditor.pageSlug")}
          </label>
          <input
            id="page-slug"
            name="slug"
            type="text"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value.toLowerCase().replace(/\s+/g, "-"));
              setSlugManuallyEdited(true);
              setValidationErrors((prev) => ({ ...prev, slug: undefined }));
            }}
            placeholder={t("Admin.PageEditor.slugPlaceholder")}
            aria-invalid={validationErrors.slug ? "true" : undefined}
            className={`w-full px-3 py-2 rounded-lg border bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring ${
              validationErrors.slug ? "border-destructive" : "border-border"
            }`}
          />
          {validationErrors.slug ? (
            <p className="text-destructive text-xs mt-1">{validationErrors.slug}</p>
          ) : (
            <p className="text-xs text-muted-foreground mt-1">
              {t("Admin.PageEditor.slugHint").replace("{slug}", slug || "your-slug")}
            </p>
          )}
        </div>
      )}

      {/* Navigation Toggles */}
      <div className="bg-card border border-border rounded-xl p-5">
        <h2 className="font-semibold text-sm mb-3 text-muted-foreground uppercase tracking-wide">
          {t("Admin.PageEditor.navigationPlacement")}
        </h2>
        <div className="flex gap-6">
          <ToggleSwitch
            label={t("Admin.PageEditor.showInHeader")}
            checked={showInHeader}
            onChange={setShowInHeader}
          />
          <ToggleSwitch
            label={t("Admin.PageEditor.showInFooter")}
            checked={showInFooter}
            onChange={setShowInFooter}
          />
        </div>
      </div>

      {/* Locale Tabs */}
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="flex border-b border-border" role="tablist">
          {LOCALES.map((locale) => (
            <button
              key={locale}
              type="button"
              role="tab"
              aria-selected={activeLocale === locale}
              onClick={() => switchLocale(locale)}
              className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
                activeLocale === locale
                  ? "bg-primary/10 text-primary border-b-2 border-primary"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
              }`}
            >
              {LOCALE_LABELS[locale]}
            </button>
          ))}
        </div>

        <div className="p-5 space-y-4">
          {/* Title field */}
          <div className="space-y-1">
            <label htmlFor="page-title" className="block text-sm font-medium">
              {t("Admin.PageEditor.title")}
            </label>
            <input
              id="page-title"
              name="title"
              type="text"
              value={currentTranslation.title}
              onChange={(e) => {
                updateField("title", e.target.value);
                setValidationErrors((prev) => ({ ...prev, title: undefined }));
                // Auto-generate slug from title for new pages (az takes precedence)
                if (isNew && !slugManuallyEdited && (activeLocale === "az" || !translationsRef.current.az.title.trim())) {
                  setSlug(generateSlug(e.target.value));
                  setValidationErrors((prev) => ({ ...prev, slug: undefined }));
                }
              }}
              maxLength={200}
              placeholder={t("Admin.PageEditor.titlePlaceholder")}
              aria-invalid={validationErrors.title ? "true" : undefined}
              className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
                validationErrors.title ? "border-destructive" : "border-border"
              }`}
            />
            {validationErrors.title && (
              <p className="text-destructive text-xs mt-1">{validationErrors.title}</p>
            )}
          </div>

          {/* TipTap Editor */}
          <div className="space-y-1">
            <label className="block text-sm font-medium">{t("Admin.PageEditor.content")}</label>
            <div className="border border-border rounded-lg overflow-hidden bg-background">
              <EditorToolbar editor={editor} />
              <EditorContent editor={editor} />
            </div>
          </div>
        </div>
      </div>

      {/* SEO Fields */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-4">
        <h2 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">
          {t("Admin.PageEditor.seo")}
        </h2>

        <div className="space-y-1">
          <label htmlFor="page-meta-title" className="block text-sm font-medium">
            {t("Admin.PageEditor.metaTitle")}
          </label>
          <input
            id="page-meta-title"
            name="meta_title"
            type="text"
            value={currentTranslation.meta_title}
            onChange={(e) => updateField("meta_title", e.target.value)}
            maxLength={160}
            placeholder={t("Admin.PageEditor.metaTitlePlaceholder")}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p className="text-xs text-muted-foreground">
            {t("Admin.PageEditor.metaTitleCount").replace("{count}", String(currentTranslation.meta_title.length))}
          </p>
        </div>

        <div className="space-y-1">
          <label htmlFor="page-meta-description" className="block text-sm font-medium">
            {t("Admin.PageEditor.metaDescription")}
          </label>
          <textarea
            id="page-meta-description"
            name="meta_description"
            value={currentTranslation.meta_description}
            onChange={(e) => updateField("meta_description", e.target.value)}
            maxLength={500}
            rows={3}
            placeholder={t("Admin.PageEditor.metaDescPlaceholder")}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
          />
          <p className="text-xs text-muted-foreground">
            {t("Admin.PageEditor.metaDescCount").replace("{count}", String(currentTranslation.meta_description.length))}
          </p>
        </div>
      </div>
      {/* Unsaved-changes guard */}
      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
