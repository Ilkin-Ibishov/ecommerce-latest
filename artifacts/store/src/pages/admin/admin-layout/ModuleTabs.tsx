import { useI18n } from "@/lib/i18n/context";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { ChipLinks } from "@/components/ui/chip-links";
import { CountPill } from "@/components/ui/count-pill";
import type { NavModule, NavTab } from "./modules";
import { useNeedsYouCounts } from "./useNeedsYouCounts";

/** The module's pages: an underline row from tablet up, a scrolling chip row on a phone. */
export function ModuleTabs({ module, active }: { module: NavModule; active: NavTab }) {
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
  return (
    <>
      <div className="hidden md:block"><UnderlineTabs items={items} active={active.href} ariaLabel={ariaLabel} /></div>
      <ChipLinks items={items} active={active.href} ariaLabel={ariaLabel} className="md:hidden" />
    </>
  );
}
