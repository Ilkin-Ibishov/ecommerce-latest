import { normalizePhone, validateAzPhone } from "./otp";

/** #287: the gift part of a checkout body, as the OpenAPI schema `OrderRecipientInput` allows it. */
export interface OrderRecipientBody {
  recipient_name: string;
  recipient_phone: string;
  card_text?: string | null;
  card_from?: string | null;
  payer?: "sender" | "recipient";
  hide_prices?: boolean;
  call_first?: "sender" | "recipient";
}

/** The `p_recipient` argument of `place_recipient_order`, trimmed and with the recipient's phone in +994 form. */
export interface OrderRecipientArg {
  recipient_name: string;
  recipient_phone: string;
  card_text: string | null;
  card_from: string | null;
  payer: "sender" | "recipient";
  hide_prices: boolean;
  call_first: "sender" | "recipient";
}

export type RecipientArgResult = { ok: true; gift: OrderRecipientArg } | { ok: false; body: { error: string; field: string } };

function trimmedOrNull(value: string | null | undefined): string | null {
  const t = (value ?? "").trim();
  return t === "" ? null : t;
}

/**
 * Checks what the schema cannot: a name that is not only spaces and an Azerbaijani phone the courier can call.
 * The database still enforces the store's switches (module on, recipient may pay) in the same call as the order.
 */
export function recipientArg(body: OrderRecipientBody): RecipientArgResult {
  const name = body.recipient_name.trim();
  if (!name) return { ok: false, body: { error: "recipient_invalid", field: "recipient_name" } };
  const phone = normalizePhone(body.recipient_phone);
  if (!validateAzPhone(phone)) return { ok: false, body: { error: "recipient_invalid", field: "recipient_phone" } };
  const payer = body.payer ?? "sender";
  return {
    ok: true,
    gift: {
      recipient_name: name,
      recipient_phone: phone,
      card_text: trimmedOrNull(body.card_text),
      card_from: trimmedOrNull(body.card_from),
      payer,
      hide_prices: payer === "sender" && body.hide_prices !== false,
      call_first: body.call_first ?? "sender",
    },
  };
}
