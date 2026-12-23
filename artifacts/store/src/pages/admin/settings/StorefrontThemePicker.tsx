import { Check } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/ui/panel";
import { STOREFRONT_THEMES, resolveStorefrontTheme, type StorefrontThemeId } from "@/lib/settings/storefront-theme";

interface Props {
  value: StorefrontThemeId | undefined;
  onChange: (theme: StorefrontThemeId) => void;
}

/** Small drawing of each theme: ground, a title bar and an action in the store's accent. */
const PREVIEW: Record<StorefrontThemeId, { ground: string; bar: string; line: string }> = {
  d: { ground: "#F5F6F8", bar: "#111318", line: "#D3D5DA" },
  bayram: { ground: "#F4ECE3", bar: "#22191A", line: "#C9A14A" },
};

/**
 * Settings › Look: the shop window theme (docs/design-notes/storefront-themes.md). One choice among the free
 * themes; it is saved with the rest of the settings form. The shop admin keeps design D whatever is picked.
 */
export function StorefrontThemePicker({ value, onChange }: Props) {
  const { t } = useI18n();
  const current = resolveStorefrontTheme(value);
  return (
    <Panel title={t("Admin.Settings.themeTitle")} description={t("Admin.Settings.themeHint")}>
      <div role="radiogroup" aria-label={t("Admin.Settings.themeTitle")} data-field="storefront_theme" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {STOREFRONT_THEMES.map((id) => {
          const on = id === current;
          const p = PREVIEW[id];
          return (
            <label
              key={id}
              className={cn(
                "flex cursor-pointer gap-4 rounded-2xl border-2 p-3 transition-colors duration-200 ease-d motion-reduce:transition-none",
                "focus-within:ring-2 focus-within:ring-ring",
                on ? "border-foreground" : "border-border hover:border-input",
              )}
            >
              <input
                type="radio"
                name="storefront_theme"
                value={id}
                checked={on}
                onChange={() => onChange(id)}
                className="sr-only"
              />
              <span aria-hidden="true" className="relative h-20 w-24 shrink-0 overflow-hidden rounded-[10px]" style={{ background: p.ground }}>
                <span className="absolute left-2.5 right-8 top-3 h-2 rounded" style={{ background: p.bar }} />
                <span className="absolute left-2.5 right-12 top-7 h-1.5 rounded" style={{ background: p.line }} />
                <span className="absolute bottom-3 left-2.5 h-4 w-10 rounded-md bg-primary" />
              </span>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">{t(`Admin.Settings.theme_${id}`)}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", on ? "bg-success/10 text-success" : "bg-muted text-text-2")}>
                    {on ? t("Admin.Settings.themeActive") : t("Admin.Settings.themeFree")}
                  </span>
                  {on && <Check size={16} aria-hidden="true" className="text-success" />}
                </span>
                <span className="text-sm leading-snug text-muted-foreground">{t(`Admin.Settings.theme_${id}_desc`)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </Panel>
  );
}
