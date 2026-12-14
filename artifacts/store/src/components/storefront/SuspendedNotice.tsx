/**
 * SuspendedNotice — full-page notice displayed when the store's Platform_Status is 'suspended'.
 *
 * This component replaces all normal storefront content (product listings, cart controls,
 * checkout actions) with a localized "Store temporarily unavailable" message.
 * It renders in the active storefront locale (az/ru/en), defaulting to 'az' if unsupported.
 *
 * The API layer returns HTTP 503 for storefront reads when the store is suspended;
 * this component is the SPA-side visual for that state.
 *
 * Feature: super-admin-platform
 * Requirements: 3.3, 3.4, 3.7, 4.1, 4.2, 4.3, 4.5
 */
import { useI18n } from "@/lib/i18n/context";
import { Store } from "lucide-react";
import { EmptyState } from "@/components/storefront/states/EmptyState";

export function SuspendedNotice() {
  const { t } = useI18n();

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState icon={Store} as="h1" role="status" title={t("SuspendedNotice.title")} message={t("SuspendedNotice.message")} />
    </div>
  );
}

export default SuspendedNotice;
