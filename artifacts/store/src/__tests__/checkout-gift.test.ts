import { describe, it, expect } from "vitest";
import { EMPTY_GIFT, giftBody, giftErrors, pricesHidden, wrapChoice, wrapPriceRange } from "@/lib/checkout-gift";

// #287 G2: the checkout's "send as a gift" form and the `gift` field it sends with POST /orders.
const filled = { ...EMPTY_GIFT, on: true, recipientName: " Leyla ", recipientPhone: "050 111 22 33", cardText: " Təbriklər! ", cardFrom: " Kamran " };

describe("giftBody", () => {
  it("sends nothing for an ordinary order or when the shop has the module off", () => {
    expect(giftBody(EMPTY_GIFT, { enabled: true, recipient_can_pay: false })).toBeUndefined();
    expect(giftBody(filled, { enabled: false, recipient_can_pay: false })).toBeUndefined();
    expect(giftBody(filled, undefined)).toBeUndefined();
  });

  it("trims the text, writes the phone in +994 form and keeps the sign-off", () => {
    expect(giftBody(filled, { enabled: true, recipient_can_pay: false })).toEqual({
      recipient_name: "Leyla", recipient_phone: "+994501112233", card_text: "Təbriklər!", card_from: "Kamran",
      payer: "sender", hide_prices: true, call_first: "sender", wrap_variant_id: null,
    });
  });

  it("signs with the buyer's name when no sign-off is typed, and with none when anonymous", () => {
    const on = { enabled: true, recipient_can_pay: false };
    expect(giftBody({ ...filled, cardFrom: " " }, on, " Kamran ")?.card_from).toBe("Kamran");
    expect(giftBody({ ...filled, anonymous: true }, on, "Kamran")?.card_from).toBeNull();
  });

  it("keeps the sender as payer unless the shop lets the recipient pay, and then shows the prices", () => {
    const asked = { ...filled, payer: "recipient" as const };
    expect(giftBody(asked, { enabled: true, recipient_can_pay: false })?.payer).toBe("sender");
    expect(giftBody(asked, { enabled: true, recipient_can_pay: true })).toMatchObject({ payer: "recipient", hide_prices: false });
  });
});

describe("giftErrors and pricesHidden", () => {
  it("asks for the recipient's name and a phone the courier can call", () => {
    expect(giftErrors({ ...EMPTY_GIFT, on: true })).toEqual({
      gift_recipient_name: "Checkout.fieldRequired", gift_recipient_phone: "Checkout.fieldRequired" });
    expect(giftErrors({ ...filled, recipientPhone: "12" }).gift_recipient_phone).toBe("Checkout.invalidPhone");
    expect(giftErrors(filled)).toEqual({});
    expect(giftErrors(EMPTY_GIFT)).toEqual({});
  });

  it("never hides prices when the recipient pays", () => {
    expect(pricesHidden({ ...filled, payer: "recipient", hidePrices: true })).toBe(false);
    expect(pricesHidden(filled)).toBe(true);
  });
});

// #913: the packaging choice, one of the shop's choices as GET /site-settings lists them.
describe("packaging", () => {
  const wrap = { product_id: "p-wrap", title: "Qablaşdırma", options: [
    { variant_id: "v-std", label: "Standart", price: 0 },
    { variant_id: "v-gold", label: "Qızılı lent", price: 5 },
    { variant_id: "v-box", label: "Premium qutu", price: 12 },
  ] };
  const on = { enabled: true, recipient_can_pay: false, wrap };

  it("sends the picked choice and none when nothing is picked", () => {
    expect(giftBody({ ...filled, wrapVariantId: "v-gold" }, on)?.wrap_variant_id).toBe("v-gold");
    expect(giftBody(filled, on)?.wrap_variant_id).toBeNull();
  });

  it("drops a pick the shop no longer offers, and any pick while the gift is off", () => {
    expect(wrapChoice({ ...filled, wrapVariantId: "v-gone" }, on)).toBeNull();
    expect(giftBody({ ...filled, wrapVariantId: "v-gone" }, on)?.wrap_variant_id).toBeNull();
    expect(wrapChoice({ ...filled, on: false, wrapVariantId: "v-gold" }, on)).toBeNull();
    expect(wrapChoice({ ...filled, wrapVariantId: "v-gold" }, { enabled: true, recipient_can_pay: false })).toBeNull();
    expect(wrapChoice({ ...filled, wrapVariantId: "v-box" }, on)?.price).toBe(12);
  });

  it("names the price range for the product page", () => {
    expect(wrapPriceRange(wrap)).toBe("0.00–12.00 AZN");
    expect(wrapPriceRange({ product_id: "p", title: "Q", options: [{ variant_id: "v", label: "A", price: 3 }] })).toBe("3.00 AZN");
    expect(wrapPriceRange(null)).toBeNull();
    expect(wrapPriceRange({ product_id: "p", title: "Q", options: [] })).toBeNull();
  });
});
