import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { formatAzn } from "@/lib/format-money";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { D_PANEL, D_PANEL_TITLE } from "@/lib/design/d-classes";
import { getOrderRecipient, type OrderRecipientRow } from "@/lib/queries/order-recipient";

/** #287 G3: the order's gift row, or null while it loads, when the order is no gift or when the read fails. */
export function useOrderRecipient(orderId: string): OrderRecipientRow | null {
  const [row, setRow] = useState<OrderRecipientRow | null>(null);
  useEffect(() => {
    let live = true;
    getOrderRecipient(createClient(), orderId)
      .then((r) => live && setRow(r))
      .catch(() => live && setRow(null));
    return () => { live = false; };
  }, [orderId]);
  return row;
}

const OPEN = new Set(["pending", "phone_verified", "preparing", "ready_for_dispatch"]);

/**
 * #287 G3: who receives the gift, who the courier calls first, who pays, the card and the two print-outs. A
 * sender-paid gift with money left to collect gets a notice, because it cannot go out (OR026) until it is paid
 * by transfer (the transfers panel below).
 */
export function OrderGiftPanel({ orderId, gift, status, toCollect }: {
  orderId: string;
  gift: OrderRecipientRow;
  status: string;
  toCollect: number;
}) {
  const { t } = useI18n();
  const facts: [string, string][] = [
    [t("Admin.GiftOrders.recipient"), gift.recipient_name],
    [t("Admin.GiftOrders.phone"), gift.recipient_phone],
    [t("Admin.GiftOrders.callFirst"), t(gift.call_first === "recipient" ? "Admin.GiftOrders.callRecipient" : "Admin.GiftOrders.callSender")],
    [t("Admin.GiftOrders.payer"), t(gift.payer === "recipient" ? "Admin.GiftOrders.payerRecipient" : "Admin.GiftOrders.payerSender")],
    [t("Admin.GiftOrders.prices"), t(gift.hide_prices ? "Admin.GiftOrders.pricesHidden" : "Admin.GiftOrders.pricesShown")],
  ];
  const printHref = (mode: "card" | "slip") => `/admin/orders/${orderId}/gift-print?mode=${mode}`;

  return (
    <section aria-labelledby="order-gift-title" className={`${D_PANEL} flex flex-col gap-4`}>
      <h2 id="order-gift-title" className={`${D_PANEL_TITLE} flex items-center gap-2`}>
        {t("Admin.GiftOrders.badge")}
        {gift.hide_prices && (
          <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{t("Admin.GiftOrders.badgeSurprise")}</span>
        )}
      </h2>
      {gift.payer === "sender" && toCollect > 0 && OPEN.has(status) && (
        <Notice tone="warning">{t("Admin.GiftOrders.unpaid").replace("{amount}", formatAzn(toCollect))}</Notice>
      )}
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium text-ink">
              {label === t("Admin.GiftOrders.phone") ? <a className="underline-offset-2 hover:underline" href={`tel:${value}`}>{value}</a> : value}
            </dd>
          </div>
        ))}
      </dl>
      <figure className="rounded-xl border border-border bg-muted/40 p-4">
        <figcaption className="mb-2 text-[13px] text-muted-foreground">{t("Admin.GiftOrders.card")}</figcaption>
        <blockquote className="whitespace-pre-line text-[15px] text-ink">{gift.card_text || t("Admin.GiftOrders.cardEmpty")}</blockquote>
        <p className="mt-2 text-right text-[13px] text-muted-foreground">
          {t("Admin.GiftOrders.from")}: {gift.card_from || t("Admin.GiftOrders.anonymous")}
        </p>
      </figure>
      <div className="no-print flex flex-wrap gap-2">
        <a href={printHref("card")} target="_blank" rel="noopener" className={dButtonVariants({ variant: "outline" })}>
          <Printer size={15} aria-hidden="true" /> {t("Admin.GiftOrders.printCard")}
        </a>
        <a href={printHref("slip")} target="_blank" rel="noopener" className={dButtonVariants({ variant: "outline" })}>
          <Printer size={15} aria-hidden="true" /> {t("Admin.GiftOrders.printSlip")}
        </a>
      </div>
    </section>
  );
}
