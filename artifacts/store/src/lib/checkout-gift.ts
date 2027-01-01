import { formatPhone, isValidPhone } from "@/components/auth/login-flow";
import { formatAmount, formatAzn } from "@/lib/format-money";
import type { GiftWrap, GiftWrapOption } from "@/lib/gift-wrap";

export type { GiftWrap, GiftWrapOption } from "@/lib/gift-wrap";
export { wrapPriceRange } from "@/lib/gift-wrap";

/** #287: what the buyer fills in when the order is a gift (docs/archive/design-notes/gift-flow-287.md). */
export interface GiftForm {
  on: boolean;
  recipientName: string;
  recipientPhone: string;
  cardText: string;
  cardFrom: string;
  anonymous: boolean;
  payer: "sender" | "recipient";
  callFirst: "sender" | "recipient";
  hidePrices: boolean;
  /** #913: the packaging picked from the shop's choices, or null for none. */
  wrapVariantId: string | null;
}

export const CARD_TEXT_MAX = 150;
export const CARD_FROM_MAX = 60;

export const EMPTY_GIFT: GiftForm = {
  on: false, recipientName: "", recipientPhone: "", cardText: "", cardFrom: "", anonymous: false,
  payer: "sender", callFirst: "sender", hidePrices: true, wrapVariantId: null,
};

/** The gift module switches from GET /site-settings; missing on old cached settings, so off. */
export interface GiftModule {
  enabled: boolean;
  recipient_can_pay: boolean;
  /** #913: the shop's packaging choices, cheapest first; null or missing when it offers none. */
  wrap?: GiftWrap | null;
}

/**
 * #913: the packaging the buyer picked, while it is still one of the shop's choices. A choice the shop removed reads
 * as none, so neither the total nor the order body keeps a packaging the page no longer shows.
 */
export function wrapChoice(gift: GiftForm, module: GiftModule | undefined): GiftWrapOption | null {
  if (!gift.on || !gift.wrapVariantId) return null;
  return module?.wrap?.options.find((o) => o.variant_id === gift.wrapVariantId) ?? null;
}


/** Prices can stay hidden only while the sender pays. */
export function pricesHidden(gift: GiftForm): boolean {
  return gift.payer === "sender" && gift.hidePrices;
}

/** The field errors as i18n keys, keyed like the checkout's other fields. */
export function giftErrors(gift: GiftForm): Record<string, string> {
  if (!gift.on) return {};
  const errors: Record<string, string> = {};
  if (!gift.recipientName.trim()) errors.gift_recipient_name = "Checkout.fieldRequired";
  if (!gift.recipientPhone.trim()) errors.gift_recipient_phone = "Checkout.fieldRequired";
  else if (!isValidPhone(formatPhone(gift.recipientPhone))) errors.gift_recipient_phone = "Checkout.invalidPhone";
  return errors;
}

/**
 * The `gift` field of POST /orders, or undefined for an ordinary order. The card is signed with the buyer's name
 * unless they typed another one or chose to stay anonymous, as the preview shows it.
 */
export function giftBody(gift: GiftForm, module: GiftModule | undefined, buyerName = "") {
  if (!gift.on || !module?.enabled) return undefined;
  const payer = module.recipient_can_pay ? gift.payer : "sender";
  return {
    recipient_name: gift.recipientName.trim(),
    recipient_phone: formatPhone(gift.recipientPhone),
    card_text: gift.cardText.trim() || null,
    card_from: gift.anonymous ? null : gift.cardFrom.trim() || buyerName.trim() || null,
    payer,
    hide_prices: payer === "sender" && gift.hidePrices,
    call_first: gift.callFirst,
    wrap_variant_id: wrapChoice(gift, module)?.variant_id ?? null,
  };
}

/**
 * #763: a gift the sender pays for is paid in advance; the payment section and the sticky total bar both read this,
 * so they never disagree. The recipient pays only when the shop allows it (same rule as giftBody).
 */
export function giftPrepaid(asGift: boolean, gift: GiftForm, module: GiftModule | undefined): boolean {
  return asGift && (module?.recipient_can_pay ? gift.payer : "sender") === "sender";
}

/**
 * #820, #833: the amount chip on CheckoutSuccess and OrderTrackingPage.
 * A prepaid gift ("sender") or a gift whose delivery fee is not yet known never says "pay on delivery".
 */
export function orderAmountChip(
  t: (key: string) => string,
  opts: { giftPayer: "sender" | "recipient" | null | undefined; feeKnown: boolean; total: number },
): string {
  const giftFeeLater = opts.giftPayer != null && !opts.feeKnown;
  if (giftFeeLater || opts.giftPayer === "sender") {
    return `${t(giftFeeLater ? "Checkout.goodsTotal" : "StoreBuy.gift.paySenderTitle")}: ${formatAzn(opts.total)}`;
  }
  return t("StoreBuy.checkout.payOnDeliveryChip").replace("{amount}", formatAmount(opts.total));
}
