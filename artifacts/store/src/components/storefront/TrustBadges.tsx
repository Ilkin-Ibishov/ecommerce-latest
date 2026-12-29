import { Truck, CreditCard, RotateCcw, ShieldCheck } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/format-money";
import { useSettings } from "@/lib/settings/context";
import { cn } from "@/lib/utils";

export default function TrustBadges() {
  const { t } = useI18n();
  const { settings } = useSettings();

  const hasThreshold =
    settings.delivery_fee_azn !== null &&
    settings.free_delivery_threshold_azn !== null &&
    Number(settings.free_delivery_threshold_azn) > 0;

  const badges = [
    ...(hasThreshold
      ? [
          {
            icon: Truck,
            title: t("TrustBadges.freeDelivery"),
            subtitle: t("TrustBadges.freeDeliverySubtitle").replace(
              "{amount}",
              formatAmount(settings.free_delivery_threshold_azn),
            ),
          },
        ]
      : []),
    {
      icon: CreditCard,
      title: t("TrustBadges.payOnDelivery"),
      subtitle: t("TrustBadges.payOnDeliverySubtitle"),
    },
    {
      icon: RotateCcw,
      title: t("TrustBadges.easyReturns"),
      subtitle: t("TrustBadges.easyReturnsSubtitle"),
    },
    {
      icon: ShieldCheck,
      title: t("TrustBadges.secureShopping"),
      subtitle: t("TrustBadges.secureShoppingSubtitle"),
    },
  ];

  return (
    <section
      aria-label={t("StoreChrome.home.perks")}
      className={cn("grid grid-cols-2 border-y border-border", badges.length === 3 ? "md:grid-cols-3" : "md:grid-cols-4")}
    >
      {badges.map(({ icon: Icon, title, subtitle }) => (
        <div
          key={title}
          className="flex flex-col gap-1.5 border-border py-5 pr-4 max-md:last:odd:col-span-2 max-md:[&:nth-child(even)]:border-l max-md:[&:nth-child(even)]:pl-4 max-md:[&:nth-child(n+3)]:border-t md:border-l md:px-6 md:py-7 md:first:border-l-0 md:first:pl-0"
        >
          <Icon size={20} aria-hidden="true" className="mb-1 text-foreground" strokeWidth={1.75} />
          <p className="text-[15px] font-semibold leading-snug text-foreground md:text-[17px]">{title}</p>
          <p className="text-[13px] leading-normal text-muted-foreground md:text-[15px]">{subtitle}</p>
        </div>
      ))}
    </section>
  );
}
