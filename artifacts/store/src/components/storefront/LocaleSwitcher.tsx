import { useLocation } from "wouter";

export function LocaleSwitcher({ currentLocale }: { currentLocale: string }) {
  const [location] = useLocation();
  const locales = ["az", "ru", "en"];

  const switchLocale = (newLocale: string) => {
    const parts = location.split("/").filter(Boolean);
    if (locales.includes(parts[0])) parts[0] = newLocale;
    else parts.unshift(newLocale);
    const search = window.location.search || "";
    window.location.href = `/${parts.join("/")}${search}${window.location.hash || ""}`;
  };

  return (
    <div className="flex items-center gap-0.5 border border-[hsl(var(--border))] rounded-lg overflow-hidden">
      {locales.map((l) => (
        <button key={l} onClick={() => switchLocale(l)}
          aria-label={`Switch to ${l.toUpperCase()}`}
          aria-current={currentLocale === l ? "true" : undefined}
          className={`min-w-9 min-h-9 px-2 text-xs sm:min-w-0 sm:min-h-0 sm:px-2 sm:py-1 font-semibold transition ${currentLocale === l ? "bg-[hsl(var(--primary))] text-white" : "text-[hsl(var(--foreground)/0.6)] hover:text-[hsl(var(--primary))] hover:bg-[hsl(var(--muted)/0.2)]"}`}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
