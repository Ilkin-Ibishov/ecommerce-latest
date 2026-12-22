import { useEffect, useState, useCallback, useRef } from "react";
import { useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import LinkExtension from "@tiptap/extension-link";
import ImageExtension from "@tiptap/extension-image";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import {
  LOCALES,
  cloneTranslations,
  createEmptyTranslations,
  generateSlug,
  isTranslationDirty,
  type Locale,
  type PageData,
  type PageTranslation,
} from "./page-editor-page/helpers";
import {
  LocaleEditorSection,
  NavigationSection,
  SlugSection,
  type ValidationErrors,
} from "./page-editor-page/PageEditorSections";
import { SeoSection } from "./page-editor-page/SeoSection";
import {
  PageEditorHeader,
  PageEditorLoadError,
  PageEditorLoading,
  PageEditorNotFound,
} from "./page-editor-page/PageEditorChrome";
import { usePageEditorSave } from "./page-editor-page/usePageEditorSave";

export {
  LOCALES,
  generateSlug,
  getLocalesToSave,
  isTranslationDirty,
  isTranslationEmpty,
  normalizeEditorHtml,
} from "./page-editor-page/helpers";
export type { Locale, PageTranslation } from "./page-editor-page/helpers";

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PageEditorPage({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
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
  const [validationErrors, setValidationErrors] = useState<ValidationErrors>({});

  const isNew = pageId === "new" && !page?.id;

  // TipTap editor
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: false,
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

  const { saving, handleSave } = usePageEditorSave({
    pageId, page, setPage, isNew, loadError, editor, activeLocale, setActiveLocale,
    translationsRef, initialTranslationsRef, setTranslations, slug, setSlug,
    showInHeader, showInFooter, setValidationErrors,
  });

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

  if (loading) return <PageEditorLoading />;
  if (loadError) return <PageEditorLoadError message={loadError} onRetry={loadPage} />;
  if (!page && pageId !== "new") return <PageEditorNotFound />;

  // ─── Render ───────────────────────────────────────────────────────────────

  const currentTranslation = translations[activeLocale];

  return (
    <div className="space-y-6 max-w-4xl max-md:pb-14">
      <PageEditorHeader page={page} saving={saving} onSave={handleSave} />

      {/* Slug (new pages only) */}
      {isNew && (
        <SlugSection
          slug={slug}
          error={validationErrors.slug}
          onChange={(value) => {
            setSlug(value.toLowerCase().replace(/\s+/g, "-"));
            setSlugManuallyEdited(true);
            setValidationErrors((prev) => ({ ...prev, slug: undefined }));
          }}
        />
      )}

      <NavigationSection
        showInHeader={showInHeader}
        showInFooter={showInFooter}
        setShowInHeader={setShowInHeader}
        setShowInFooter={setShowInFooter}
      />

      <LocaleEditorSection
        activeLocale={activeLocale}
        switchLocale={switchLocale}
        translation={currentTranslation}
        titleError={validationErrors.title}
        editor={editor}
        onTitleChange={(value) => {
          updateField("title", value);
          setValidationErrors((prev) => ({ ...prev, title: undefined }));
          // Auto-generate slug from title for new pages (az takes precedence)
          if (isNew && !slugManuallyEdited && (activeLocale === "az" || !translationsRef.current.az.title.trim())) {
            setSlug(generateSlug(value));
            setValidationErrors((prev) => ({ ...prev, slug: undefined }));
          }
        }}
      />

      <SeoSection translation={currentTranslation} updateField={updateField} />
      {/* Unsaved-changes guard */}
      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
