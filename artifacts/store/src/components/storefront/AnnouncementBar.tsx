import { useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/format-money";
import { useSettings } from "@/lib/settings/context";

/** Thin promo line above the header (design D): white, 13 px, one 1 px line under it. */
export default function AnnouncementBar() {
  const [dismissed, setDismissed] = useState(false);
  const { t } = useI18n();
  const { settings } = useSettings();
  const threshold = settings.free_delivery_threshold_azn;

  if (dismissed || !threshold || threshold <= 0) return null;
  return (
    <div data-announcement="" className="relative flex w-full max-w-full items-center justify-center overflow-x-clip border-b border-border bg-background px-11 py-2 text-[13px] leading-snug text-text-2">
      <span className="text-center text-balance">
        {t("AnnouncementBar.message").replace("{amount}", formatAmount(threshold))}
      </span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="absolute right-0 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        aria-label={t("Aria.close")}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
