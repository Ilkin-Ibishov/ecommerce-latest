import { useState } from "react";
import { X, Truck } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";

export default function AnnouncementBar() {
  const [dismissed, setDismissed] = useState(false);
  const { t } = useI18n();
  const { settings } = useSettings();
  const threshold = settings.free_delivery_threshold_azn;

  if (dismissed || !threshold || threshold <= 0) return null;
  return (
    <div className="bg-yellow-500 text-gray-900 text-xs sm:text-sm py-2 px-8 flex items-center justify-center gap-2 relative font-medium w-full max-w-full overflow-x-clip">
      <Truck size={14} className="shrink-0" />
      <span className="text-center">
        {t("AnnouncementBar.message").replace("{amount}", String(threshold))}
      </span>
      <button
        onClick={() => setDismissed(true)}
        className="absolute right-0 top-1/2 -translate-y-1/2 min-w-11 min-h-11 flex items-center justify-center hover:opacity-60 transition"
        aria-label={t("Aria.close")}
      >
        <X size={14} />
      </button>
    </div>
  );
}
