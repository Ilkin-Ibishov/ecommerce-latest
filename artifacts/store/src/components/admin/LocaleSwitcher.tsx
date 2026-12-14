import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

interface LocaleSwitcherProps {
  current: string;
  onChange: (locale: string) => void;
}

const locales = ["az", "ru", "en"] as const;

export function LocaleSwitcher({ current, onChange }: LocaleSwitcherProps) {
  const { t } = useI18n();
  return (
    <div className="flex gap-0.5 rounded-[10px] bg-secondary p-0.5" role="group" aria-label={t("Admin.Common.languageSelection")}>
      {locales.map((loc) => (
        <button
          key={loc}
          type="button"
          aria-pressed={loc === current}
          onClick={() => onChange(loc)}
          aria-label={t("Admin.Common.switchToLang").replace("{lang}", t(`Admin.Common.lang_${loc}`))}
          className={cn(
            "d-press min-h-11 flex-1 rounded-lg px-2.5 text-xs font-semibold transition-colors md:min-h-8",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            loc === current
              ? "bg-foreground text-background"
              : "text-text-2 hover:bg-background hover:text-ink"
          )}
        >
          {loc.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
