import { useEffect, useState } from "react";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";

/** Global brand banner on/off switch. Reports toggle failures through `onError`. */
export function BrandBannerToggle({ onError }: { onError: (message: string | null) => void }) {
  const { t } = useI18n();
  const [bannerEnabled, setBannerEnabled] = useState(true);
  const [bannerLoading, setBannerLoading] = useState(true);
  const [togglingBanner, setTogglingBanner] = useState(false);

  // Fetch brand_banner_enabled setting on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await adminFetch(apiUrl("/admin/settings"));
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const setting = Array.isArray(data)
          ? data.find((s: { key: string }) => s.key === "brand_banner_enabled")
          : null;
        if (setting) {
          setBannerEnabled(setting.value === "true");
        }
      } catch {
        // Keep default (enabled)
      } finally {
        if (!cancelled) setBannerLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Toggle brand banner setting
  const handleBannerToggle = async () => {
    const newValue = !bannerEnabled;
    setTogglingBanner(true);
    onError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl("/admin/settings"), {
        method: "PATCH",
        body: JSON.stringify({ brand_banner_enabled: newValue ? "true" : "false" }),
      });
      setBannerEnabled(newValue);
    } catch (err) {
      onError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setTogglingBanner(false);
    }
  };

  return (
      <div className="rounded-2xl border border-border bg-card px-4 py-3 flex items-center justify-between">
        <span className="text-sm font-medium">{t("Admin.Brands.showBanner")}</span>
        <button
          onClick={handleBannerToggle}
          disabled={bannerLoading || togglingBanner}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 ${
            bannerEnabled ? "bg-primary" : "bg-muted"
          }`}
          role="switch"
          aria-checked={bannerEnabled}
          aria-label={t("Admin.Brands.showBanner")}
        >
          <span
            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
              bannerEnabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>
  );
}
