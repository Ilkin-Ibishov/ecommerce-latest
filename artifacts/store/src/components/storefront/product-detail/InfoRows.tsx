import type { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/format-money";
import { useSettings } from "@/lib/settings/context";
import { wrapPriceRange } from "@/lib/gift-wrap";

import { fill } from "@/lib/i18n/fill";
function Row({ dot, children }: { dot: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[24px_1fr] gap-3 border-b border-border py-3.5 text-sm leading-[1.45]">
      <span aria-hidden className={cn("mt-1.5 ml-1.5 size-2 rounded-full", dot)} />
      <div>{children}</div>
    </li>
  );
}

/** Design D delivery, gift (#913, only with the gift module on) and return rows under the buy button (Product board). */
export function InfoRows({ locale }: { locale: string }) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const threshold = settings.free_delivery_threshold_azn;
  const wrapRange = wrapPriceRange(settings.gift?.wrap);
  const freeDelivery = settings.delivery_fee_azn !== null && threshold !== null && Number(threshold) > 0;

  return (
    <ul className="flex flex-col border-t border-border">
      <Row dot="bg-success">
        <span className="font-semibold">{t("StoreBrowse.product.payTitle")}</span>{" "}
        <span className="text-text-2">{t("StoreBrowse.product.payBody")}</span>
      </Row>
      {settings.gift?.enabled && (
        <Row dot="bg-primary">
          <span className="font-semibold">{t("StoreBrowse.product.giftTitle")}</span>{" "}
          <span className="text-text-2">{t("StoreBrowse.product.giftBody")}</span>
          {wrapRange && <span className="text-text-2"> {fill(t("StoreBrowse.product.giftWrap"), { range: wrapRange })}</span>}
        </Row>
      )}
      {freeDelivery && (
        <Row dot="bg-foreground">
          <span className="text-text-2">{fill(t("StoreBrowse.product.freeDelivery"), { amount: formatAmount(threshold) })}</span>
        </Row>
      )}
      <Row dot="bg-input">
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href={`/${locale}/policies/delivery`} className="d-link font-medium text-foreground">
            {t("StoreBrowse.product.deliveryRules")}
          </Link>
          <Link href={`/${locale}/policies/returns`} className="d-link font-medium text-foreground">
            {t("StoreBrowse.product.returnRules")}
          </Link>
        </span>
      </Row>
    </ul>
  );
}
