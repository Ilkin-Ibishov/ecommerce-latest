import { useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useLocation } from "wouter";
import type { Editor } from "@tiptap/react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";
import {
  LOCALES,
  LOCALE_LABELS,
  generateSlug,
  getLocalesToSave,
  normalizeEditorHtml,
  type Locale,
  type PageData,
  type PageTranslation,
} from "./helpers";
import type { ValidationErrors } from "./PageEditorSections";

type Translations = Record<Locale, PageTranslation>;

interface Params {
  pageId: string;
  page: PageData | null;
  setPage: Dispatch<SetStateAction<PageData | null>>;
  isNew: boolean;
  loadError: string | null;
  editor: Editor;
  activeLocale: Locale;
  setActiveLocale: Dispatch<SetStateAction<Locale>>;
  translationsRef: MutableRefObject<Translations>;
  initialTranslationsRef: MutableRefObject<Translations>;
  setTranslations: Dispatch<SetStateAction<Translations>>;
  slug: string;
  setSlug: Dispatch<SetStateAction<string>>;
  showInHeader: boolean;
  showInFooter: boolean;
  setValidationErrors: Dispatch<SetStateAction<ValidationErrors>>;
}

export function usePageEditorSave(p: Params) {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const [saving, setSaving] = useState(false);
  const { pageId, page, setPage, isNew, loadError, editor, activeLocale, setActiveLocale } = p;
  const { translationsRef, initialTranslationsRef, setTranslations, slug, setSlug } = p;
  const { showInHeader, showInFooter, setValidationErrors } = p;

  const handleSave = async () => {
    if (saving || loadError || (!isNew && !page)) return;

    // Clear previous validation errors
    setValidationErrors({});

    // Capture the current editor content into translation state
    const currentContent = editor
      ? editor.getHTML()
      : translationsRef.current[activeLocale].content;
    const currentTranslations: Translations = {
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
    const errors: ValidationErrors = {};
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

  return { saving, handleSave };
}
