import { Gift } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { CARD_FROM_MAX, CARD_TEXT_MAX, pricesHidden, type GiftForm, type GiftWrap } from "@/lib/checkout-gift";
import { CheckoutGiftWrap } from "./CheckoutGiftWrap";

interface CheckoutGiftBlockProps {
  value: GiftForm;
  onChange: (next: GiftForm) => void;
  /** The owner lets the recipient pay at the door (store setting recipient_pays_enabled). */
  recipientCanPay: boolean;
  /** #913: the shop's packaging choices, or null when it offers none. */
  wrap?: GiftWrap | null;
  /** The buyer's own name, shown on the card preview as the default sign-off. */
  buyerName: string;
  /** Already translated, like the checkout's other field errors. */
  errors: Record<string, string>;
}

/**
 * #287 G2: "send as a gift" on the checkout. Off, it is one switch and the order goes to the buyer as before.
 * On, it asks for the recipient, who the courier calls first, the card, the packaging (#913, when the shop offers it)
 * and, where the shop allows it, who pays.
 * The recipient's address is the delivery address above, which then reads "Hədiyyəni alanın ünvanı".
 */
export function CheckoutGiftBlock({ value, onChange, recipientCanPay, wrap = null, buyerName, errors }: CheckoutGiftBlockProps) {
  const { t } = useI18n();
  const set = (patch: Partial<GiftForm>) => onChange({ ...value, ...patch });
  const signature = value.anonymous ? "" : value.cardFrom.trim() || buyerName.trim();

  return (
    <div className="flex flex-col gap-4">
      <Switch checked={value.on} onCheckedChange={(on) => set({ on })} label={t("StoreBuy.gift.switch")} />
      <p className="-mt-2 text-[13px] leading-relaxed text-muted-foreground">
        {t(value.on ? "StoreBuy.gift.switchOnHint" : "StoreBuy.gift.switchOffHint")}
      </p>
      {value.on && (
        <div className="d-rise flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="gift-recipient-name" label={t("StoreBuy.gift.recipientName")} required error={errors.gift_recipient_name}>
              <Input size="touch" className="rounded-[10px]" value={value.recipientName} maxLength={120} autoComplete="off"
                onChange={(e) => set({ recipientName: e.target.value })} />
            </Field>
            <Field id="gift-recipient-phone" label={t("StoreBuy.gift.recipientPhone")} required hint={t("StoreBuy.gift.recipientPhoneHint")}
              error={errors.gift_recipient_phone}>
              <Input size="touch" className="rounded-[10px]" type="tel" inputMode="tel" autoComplete="off" value={value.recipientPhone} maxLength={20}
                placeholder="+994 50 123 45 67" onChange={(e) => set({ recipientPhone: e.target.value })} />
            </Field>
          </div>

          <div className="flex flex-col gap-2">
            <span id="gift-call-first" className="text-sm font-medium text-ink">{t("StoreBuy.gift.callFirst")}</span>
            <SegmentedControl aria-label={t("StoreBuy.gift.callFirst")} size="touch" value={value.callFirst}
              onValueChange={(callFirst) => set({ callFirst })}
              options={[
                { value: "sender", label: t("StoreBuy.gift.callSender") },
                { value: "recipient", label: t("StoreBuy.gift.callRecipient") },
              ]} />
            <p className="text-[13px] text-muted-foreground">
              {t(value.callFirst === "sender" ? "StoreBuy.gift.callSenderHint" : "StoreBuy.gift.callRecipientHint")}
            </p>
          </div>

          <Field id="gift-card-text" label={t("StoreBuy.gift.cardText")}
            hint={`${value.cardText.length} / ${CARD_TEXT_MAX}`}>
            <Textarea size="touch" className="resize-none rounded-[10px]" rows={3} maxLength={CARD_TEXT_MAX} value={value.cardText}
              placeholder={t("StoreBuy.gift.cardPlaceholder")} onChange={(e) => set({ cardText: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field id="gift-card-from" label={t("StoreBuy.gift.cardFrom")}>
              <Input size="touch" className="rounded-[10px]" value={value.anonymous ? "" : value.cardFrom} maxLength={CARD_FROM_MAX}
                disabled={value.anonymous} placeholder={buyerName.trim() || undefined}
                onChange={(e) => set({ cardFrom: e.target.value })} />
            </Field>
            <Checkbox label={t("StoreBuy.gift.anonymous")} checked={value.anonymous}
              onChange={(e) => set({ anonymous: e.target.checked })} />
          </div>

          {(value.cardText.trim() || signature) && (
            <figure aria-label={t("StoreBuy.gift.previewLabel")}
              className="d-rise mx-auto flex aspect-[148/105] w-full max-w-[340px] flex-col justify-between rounded-xl border border-border bg-background p-5 shadow-sm">
              <Gift aria-hidden="true" className="size-5 text-primary" />
              <blockquote className="whitespace-pre-line text-center text-[15px] leading-relaxed text-ink">{value.cardText.trim()}</blockquote>
              <figcaption className="text-right text-[13px] text-muted-foreground">{signature}</figcaption>
            </figure>
          )}

          {wrap && wrap.options.length > 0 && (
            <CheckoutGiftWrap wrap={wrap} value={value.wrapVariantId} onChange={(wrapVariantId) => set({ wrapVariantId })} />
          )}

          {recipientCanPay && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-ink">{t("StoreBuy.gift.payer")}</span>
              <SegmentedControl aria-label={t("StoreBuy.gift.payer")} size="touch" value={value.payer}
                onValueChange={(payer) => set({ payer })}
                options={[
                  { value: "sender", label: t("StoreBuy.gift.payerSender") },
                  { value: "recipient", label: t("StoreBuy.gift.payerRecipient") },
                ]} />
            </div>
          )}
          <Checkbox label={t("StoreBuy.gift.hidePrices")} checked={pricesHidden(value)} disabled={value.payer === "recipient"}
            onChange={(e) => set({ hidePrices: e.target.checked })} />
          {value.payer === "recipient" && (
            <Notice tone="warning" className="rounded-xl px-4 py-3 text-[13px] leading-relaxed">{t("StoreBuy.gift.recipientPaysNote")}</Notice>
          )}
        </div>
      )}
    </div>
  );
}
