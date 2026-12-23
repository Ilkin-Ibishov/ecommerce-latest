import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { SectionNav } from "@/components/admin/stock-ui/SectionNav";
import { Notice } from "@/components/ui/notice";
import { SettingsSaveBar } from "./SettingsSaveBar";

interface Props<T extends string> {
  sections: ReadonlyArray<{ value: T; label: string; hint: string }>;
  /** Screens that belong to settings but live elsewhere (the Team module, #542), listed after the sections. */
  links?: ReadonlyArray<{ href: string; label: string; hint?: string }>;
  active: T;
  /** Calls `proceed` once the section may change; the page asks first when the open one has unsaved edits. */
  onSelect: (value: T, proceed: () => void) => void;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  successMsg: string;
  errorMsg: string;
  /** The open section saves itself: the page's save bar then shows only for unsaved edits of the other sections. */
  selfSaving?: boolean;
  /** On phones, jump directly into the active section instead of the section menu (e.g. deep-linked ?tab=bank). */
  initialOpen?: boolean;
  children: ReactNode;
  /** The page uses it to scroll to the first field with an error. */
  containerRef: RefObject<HTMLDivElement | null>;
}

/**
 * Settings frame of design D. Desktop: section nav on the left, the open section on the right, save bar under it.
 * Phone and tablet: the sections as a list first; picking one opens it full width with a way back to the list.
 */
export function SettingsShell<const T extends string>({
  sections, links, active, onSelect, dirty, saving, onSave, successMsg, errorMsg, selfSaving = false, initialOpen = false, children, containerRef,
}: Props<T>) {
  const { t } = useI18n();
  // Phone only: false shows the list of sections, true shows the open section.
  const [open, setOpen] = useState(initialOpen);
  useEffect(() => {
    if (initialOpen) setOpen(true);
  }, [initialOpen]);
  const current = sections.find((s) => s.value === active);

  return (
    <div ref={containerRef} className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Settings.title")}
        subtitle={t("Admin.StockUi.settings.subtitle")}
        className={cn(open && "max-lg:hidden")}
      />

      {successMsg && (
        <p role="status" className="d-fade flex items-center gap-2 rounded-[10px] bg-success/10 px-4 py-3 text-sm text-success">
          <Check size={16} aria-hidden="true" />
          {successMsg}
        </p>
      )}
      {errorMsg && <Notice tone="danger">{errorMsg}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
        <SectionNav
          aria-label={t("Admin.StockUi.settings.navLabel")}
          items={sections}
          links={links}
          value={active}
          onSelect={(value) => onSelect(value, () => setOpen(true))}
          className={cn("d-rise lg:sticky lg:top-0", open && "max-lg:hidden")}
        />

        <div className={cn("min-w-0 space-y-6", !open && "max-lg:hidden")}>
          <div className="space-y-1 lg:hidden">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-[10px] px-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft size={16} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:-translate-x-0.5 motion-reduce:transition-none" />
              {t("Admin.Nav.settings")}
            </button>
            {current && <p className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-foreground">{current.hint}</p>}
          </div>

          <div key={String(active)} className="d-fade space-y-6">{children}</div>

          {(!selfSaving || dirty) && <SettingsSaveBar dirty={dirty} saving={saving} onSave={onSave} />}
        </div>
      </div>
    </div>
  );
}
