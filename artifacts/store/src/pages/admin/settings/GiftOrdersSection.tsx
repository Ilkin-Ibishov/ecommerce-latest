import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useStoreSetting } from "@/lib/hooks/useStoreSetting";
import { DeliverySettingSwitch } from "./DeliverySettingSwitch";
import { GiftWrapSetting } from "./GiftWrapSetting";

/**
 * #287 G3: the gift module's two store switches (store_settings), saved at once like the delivery switches, and
 * (#913) its packaging product once the module is on.
 * Both are off unless the owner turns them on (docs/archive/design-notes/gift-flow-287.md).
 */
export function GiftOrdersSection() {
  const { t } = useI18n();
  const storedEnabled = useStoreSetting("recipient_orders_enabled");
  const [enabledOverride, setEnabledOverride] = useState<boolean | null>(null);
  const giftEnabled = enabledOverride ?? (storedEnabled === "true");

  return (
    <section aria-labelledby="gift-orders-title" className="flex flex-col gap-4">
      <h2 id="gift-orders-title" className="text-lg font-semibold text-ink">{t("Admin.GiftOrders.tab")}</h2>
      <DeliverySettingSwitch settingKey="recipient_orders_enabled" labelKey="Admin.GiftOrders.enabled"
        hintKey="Admin.GiftOrders.enabledHint" defaultOn={false} divided={false}
        onToggled={setEnabledOverride} />
      <DeliverySettingSwitch settingKey="recipient_pays_enabled" labelKey="Admin.GiftOrders.recipientPays"
        hintKey={giftEnabled ? "Admin.GiftOrders.recipientPaysHint" : "Admin.GiftOrders.recipientPaysDisabledHint"}
        defaultOn={false} disabled={!giftEnabled} />
      {giftEnabled && <GiftWrapSetting />}
    </section>
  );
}
