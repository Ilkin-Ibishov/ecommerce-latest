import { useI18n } from "@/lib/i18n/context";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { CountPill } from "@/components/ui/count-pill";
import type { NavModule, NavTab } from "./modules";
import { useNeedsYouCounts } from "./useNeedsYouCounts";

/**
 * The module's pages as an underline row that scrolls sideways on a phone. #943 A2: section tabs are underlined
 * everywhere, so they never look like the filter chips under them.
 */
export function ModuleTabs({ module, active, borderless = false }: { module: NavModule; active: NavTab; borderless?: boolean }) {
  const { t } = useI18n();
  const counts = useNeedsYouCounts();
  const items = module.tabs.map((tab) => {
    const count = tab.badge ? (counts[tab.badge] ?? 0) : 0;
    return {
      key: tab.href,
      href: tab.href,
      label: (
        <>
          {t(tab.labelKey)}
          <CountPill count={count} />
        </>
      ),
    };
  });
  const ariaLabel = t("Admin.Nav.moduleTabsAria");
  // The plain box is the row the header sizes (#777); keep it.
  return (
    <div>
      <UnderlineTabs items={items} active={active.href} ariaLabel={ariaLabel} borderless={borderless} />
    </div>
  );
}
