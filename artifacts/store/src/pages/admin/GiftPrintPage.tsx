import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { selectAdminOrder } from "@/lib/queries/admin-reads";
import { getOrderRecipient, type OrderRecipientRow } from "@/lib/queries/order-recipient";
import { Notice } from "@/components/ui/notice";
import { orderNo } from "@workspace/common";

type Mode = "card" | "slip";
interface SlipLine { title: string; variant: string | null; quantity: number }
interface Loaded { gift: OrderRecipientRow | null; orderNo: string; address: string; lines: SlipLine[] }

/**
 * #287 G3: the two gift print-outs, opened in a new tab from the order's gift panel. "card" is the A6 greeting card
 * (text and sign-off only). "slip" is the A5 packing slip for the box: items and quantities, the recipient and the
 * address, and never a price, so it can go in a surprise gift. The print dialog opens once the data is in.
 */
export default function GiftPrintPage({ id }: { id: string }) {
  const { t } = useI18n();
  const mode: Mode = new URLSearchParams(window.location.search).get("mode") === "slip" ? "slip" : "card";
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const client = createClient();
    Promise.all([getOrderRecipient(client, id), selectAdminOrder(client, id)])
      .then(([gift, { data: order, error }]) => {
        if (!live) return;
        if (error || !order) { setFailed(true); return; }
        const items = (order.order_items ?? []) as Array<{ product_title_snapshot: string | null; variant_title_snapshot: string | null; quantity: number }>;
        setData({
          gift,
          orderNo: orderNo(order),
          address: String(order.delivery_address ?? ""),
          lines: items.map((i) => ({ title: i.product_title_snapshot ?? "", variant: i.variant_title_snapshot, quantity: i.quantity })),
        });
      })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    if (data?.gift) window.setTimeout(() => window.print(), 300);
  }, [data]);

  if (failed) return <Notice tone="danger" className="m-6">{t("Admin.Common.error")}</Notice>;
  if (!data) return null;
  if (!data.gift) return <Notice tone="info" className="m-6">{t("Admin.GiftOrders.notGift")}</Notice>;
  const { gift } = data;

  return (
    <main className="bg-background p-6 text-ink print:p-0">
      <style>{`@page { size: ${mode === "card" ? "A6 landscape" : "A5"}; margin: 10mm; }`}</style>
      <p className="no-print mb-4 text-sm text-muted-foreground">{t("Admin.GiftOrders.printHint")}</p>
      {mode === "card" ? (
        <figure className="mx-auto flex aspect-[148/105] max-w-[560px] flex-col justify-between border border-border p-8 print:max-w-none print:border-0">
          <Gift aria-hidden="true" className="size-6 text-primary" />
          <blockquote className="whitespace-pre-line text-center text-xl leading-relaxed">{gift.card_text ?? ""}</blockquote>
          <figcaption className="text-right text-base text-muted-foreground">{gift.card_from ?? ""}</figcaption>
        </figure>
      ) : (
        <section className="mx-auto max-w-[560px] space-y-4 print:max-w-none">
          <h1 className="text-xl font-semibold">{t("Admin.GiftOrders.slipTitle")} · #{data.orderNo}</h1>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("Admin.GiftOrders.recipient")}</dt><dd>{gift.recipient_name}</dd>
            <dt className="text-muted-foreground">{t("Admin.GiftOrders.phone")}</dt><dd>{gift.recipient_phone}</dd>
          </dl>
          <p className="text-sm">{data.address}</p>
          <table className="w-full border-collapse text-sm">
            <thead><tr className="border-b border-border text-left">
              <th className="py-2 font-medium">{t("Admin.GiftOrders.slipItem")}</th>
              <th className="py-2 text-right font-medium">{t("Admin.GiftOrders.slipQty")}</th>
            </tr></thead>
            <tbody>
              {data.lines.map((line, i) => (
                <tr key={i} className="border-b border-border">
                  <td className="py-2">{line.title}{line.variant ? ` · ${line.variant}` : ""}</td>
                  <td className="tabular py-2 text-right">{line.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[13px] text-muted-foreground">{t("Admin.GiftOrders.slipNote")}</p>
        </section>
      )}
    </main>
  );
}
