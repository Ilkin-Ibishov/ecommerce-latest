import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useGiftIntent } from "@/lib/cart/gift-intent";
import { Switch } from "@/components/ui/switch";

/**
 * #913: "Bu sifariş hədiyyədir" above the cart total, only while the shop has the gift module on. It only remembers
 * the choice; the checkout opens with its gift block on, where the buyer writes the recipient and the card.
 */
export function CartGiftSwitch() {
  const { t } = useI18n();
  const { settings } = useSettings();
  const [on, setOn] = useGiftIntent();
  const hintId = useId();
  if (!settings.gift?.enabled) return null;

  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border px-4 py-3">
      <Switch checked={on} onCheckedChange={setOn} label={t("StoreBuy.gift.cartSwitch")} aria-describedby={hintId} />
      <p id={hintId} className="text-[13px] leading-relaxed text-muted-foreground">{t(settings.gift.wrap?.options.length ? "StoreBuy.gift.cartSwitchHintWrap" : "StoreBuy.gift.cartSwitchHint")}</p>
    </div>
  );
}
