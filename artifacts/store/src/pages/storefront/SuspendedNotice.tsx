import { useI18n } from "@/lib/i18n/context";
import { Store } from "lucide-react";
import { EmptyState } from "@/components/storefront/states/EmptyState";

/**
 * SuspendedNotice — Shown when the store's platform_status is 'suspended'.
 *
 * Renders a localized "store temporarily unavailable" message using useI18n() t(key).
 * Excludes all product listings, cart controls, and checkout actions — just the notice.
 *
 * The page detects suspension from the API response (503 status) and renders this component.
 *
 * Feature: super-admin-platform
 * Requirements: 3.3, 3.4, 3.7, 4.1, 4.2, 4.3, 4.5
 */
export default function SuspendedNotice() {
  const { t } = useI18n();

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState icon={Store} as="h1" role="status" title={t("SuspendedNotice.title")} message={t("SuspendedNotice.message")} />
    </div>
  );
}
