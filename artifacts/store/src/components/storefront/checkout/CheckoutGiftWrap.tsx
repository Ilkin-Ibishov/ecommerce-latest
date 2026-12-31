import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { RadioCard } from "@/components/delivery/RadioCard";
import type { GiftWrap } from "@/lib/checkout-gift";

interface CheckoutGiftWrapProps {
  wrap: GiftWrap;
  /** The picked choice, or null for "Qablaşdırmasız". */
  value: string | null;
  onChange: (variantId: string | null) => void;
}

/**
 * #913: the packaging of a gift, from the shop's choices (Settings › Hədiyyə). "Qablaşdırmasız" comes first and is the
 * default; a picked choice is added to the order as one line and to the total.
 */
export function CheckoutGiftWrap({ wrap, value, onChange }: CheckoutGiftWrapProps) {
  const { t } = useI18n();
  const name = useId();
  // A choice the shop removed meanwhile reads as none, as the total does (wrapChoice).
  const picked = wrap.options.some((o) => o.variant_id === value) ? value : null;
  const priceOf = (price: number) => (price === 0 ? t("StoreBuy.gift.wrapFree") : `+${formatAzn(price)}`);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-ink">{t("StoreBuy.gift.wrapTitle")}</legend>
      <RadioCard name={name} value="" checked={picked === null} onChange={() => onChange(null)} title={t("StoreBuy.gift.wrapNone")} />
      {wrap.options.map((o, i) => (
        <RadioCard key={o.variant_id} name={name} value={o.variant_id} index={i + 1} checked={picked === o.variant_id}
          onChange={() => onChange(o.variant_id)} title={o.label}
          aside={<span className="tabular shrink-0 text-sm text-ink">{priceOf(o.price)}</span>} />
      ))}
    </fieldset>
  );
}
