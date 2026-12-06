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
    <div className="flex gap-1" role="group" aria-label={t("Admin.Common.languageSelection")}>
      {locales.map((loc) => (
        <button
          key={loc}
          onClick={() => onChange(loc)}
          aria-label={t("Admin.Common.switchToLang").replace("{lang}", t(`Admin.Common.lang_${loc}`))}
          className={cn(
            "px-2.5 py-1 rounded-md text-xs font-medium transition",
            loc === current
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted"
          )}
        >
          {loc.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
