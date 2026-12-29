import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { SiteSettings, FontConfig } from "@/lib/settings/context";
import type { ValidationErrors } from "./validate-settings";

/**
 * Curated list of popular Google Fonts for the Typography settings tab.
 * Each entry is the font family name used by Google Fonts.
 */
export const GOOGLE_FONTS = [
  "Geologica",
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
  "Poppins",
  "Playfair Display",
  "Merriweather",
  "Raleway",
  "Nunito",
  "Source Sans 3",
  "PT Sans",
  "Oswald",
  "Rubik",
  "Work Sans",
  "Noto Sans",
  "Fira Sans",
  "Quicksand",
  "Mulish",
  "Bitter",
] as const;

export type GoogleFontName = (typeof GOOGLE_FONTS)[number];

/**
 * Builds a Google Fonts CSS link URL to load all curated fonts for preview.
 * Uses the display=swap strategy for performance.
 */
export function buildGoogleFontsUrl(fonts: readonly string[]): string {
  const families = fonts
    .map((f) => `family=${f.replace(/\s+/g, "+")}:wght@400;700`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

// ─── Font Select Component ───────────────────────────────────────────────────

function FontSelect({
  label,
  value,
  onChange,
  error,
  fieldId,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  fieldId?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2" data-field={fieldId}>
      <label className="block text-[13px] font-medium text-foreground">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full min-h-11 rounded-[10px] border bg-background px-3 text-[15px] text-foreground placeholder:text-subtle transition-colors duration-200 ease-d hover:border-foreground/30 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20 ${
          error ? "border-destructive" : "border-input"
        }`}
        style={{ fontFamily: value ? `"${value}", sans-serif` : undefined }}
      >
        <option value="">{t("Admin.Settings.selectFont")}</option>
        {GOOGLE_FONTS.map((font) => (
          <option key={font} value={font} style={{ fontFamily: `"${font}", sans-serif` }}>
            {font}
          </option>
        ))}
      </select>
      {error && <p className="text-destructive text-xs">{error}</p>}
      {value && (
        <p
          className="text-sm text-muted-foreground mt-1"
          style={{ fontFamily: `"${value}", sans-serif` }}
        >
          The quick brown fox jumps over the lazy dog
        </p>
      )}
    </div>
  );
}

// ─── Typography Tab ──────────────────────────────────────────────────────────

interface TypographyTabProps {
  settings: SiteSettings;
  onChange: (updates: Partial<SiteSettings>) => void;
  errors?: ValidationErrors;
}

export default function TypographyTab({ settings, onChange, errors = {} }: TypographyTabProps) {
  const { t } = useI18n();
  const linkRef = useRef<HTMLLinkElement | null>(null);
  const fonts: FontConfig = settings.fonts ?? { heading: "", body: "" };

  // Inject Google Fonts link on mount to enable font preview in dropdowns
  useEffect(() => {
    const existing = document.querySelector(
      'link[data-typography-preview="true"]'
    ) as HTMLLinkElement | null;

    if (existing) {
      linkRef.current = existing;
      return;
    }

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = buildGoogleFontsUrl(GOOGLE_FONTS);
    link.setAttribute("data-typography-preview", "true");
    document.head.appendChild(link);
    linkRef.current = link;
  }, []);

  const updateFont = (key: keyof FontConfig, value: string) => {
    onChange({ fonts: { ...fonts, [key]: value } });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-6">
        <div>
          <h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">{t("Admin.Settings.typography")}</h3>
          <p className="text-xs text-muted-foreground mt-2">
            {t("Admin.Settings.typographyHint")}
          </p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <FontSelect
            label={t("Admin.Settings.headingFont")}
            value={fonts.heading}
            onChange={(v) => updateFont("heading", v)}
            error={errors["fonts.heading"]}
            fieldId="fonts.heading"
          />
          <FontSelect
            label={t("Admin.Settings.bodyFont")}
            value={fonts.body}
            onChange={(v) => updateFont("body", v)}
            error={errors["fonts.body"]}
            fieldId="fonts.body"
          />
        </div>

        {/* Preview section */}
        {(fonts.heading || fonts.body) && (
          <div className="border border-border rounded-lg p-4 bg-background space-y-3">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {t("Admin.Settings.preview")}
            </p>
            {fonts.heading && (
              <h3
                className="text-xl font-bold"
                style={{ fontFamily: `"${fonts.heading}", serif` }}
              >
                {t("Admin.Settings.headingPreview").replace("{font}", fonts.heading)}
              </h3>
            )}
            {fonts.body && (
              <p
                className="text-sm leading-relaxed"
                style={{ fontFamily: `"${fonts.body}", sans-serif` }}
              >
                {t("Admin.Settings.bodyPreview").replace("{font}", fonts.body)}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
