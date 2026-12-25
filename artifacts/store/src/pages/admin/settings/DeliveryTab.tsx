import { useId, useState } from "react";
import { DeliveryMethodsSection } from "./DeliveryMethodsSection";
import { DeliveryMaxAttemptsInput } from "./DeliveryMaxAttemptsInput";
import { DeliverySettingSwitch } from "./DeliverySettingSwitch";
import { DeliverySlotsSection } from "./DeliverySlotsSection";
import { DeliveryClosedDaysSection } from "./DeliveryClosedDaysSection";
import { useSelfDeliveryOn } from "@/lib/hooks/useSelfDeliveryOn";
import type { SiteSettings } from "@/lib/settings/context";
import { useI18n } from "@/lib/i18n/context";
import type { ValidationErrors } from "./validate-settings";

interface DeliveryTabProps {
  settings: SiteSettings;
  onChange: (updates: Partial<SiteSettings>) => void;
  errors?: ValidationErrors;
}

export default function DeliveryTab({ settings, onChange, errors = {} }: DeliveryTabProps) {
  const { t } = useI18n();
  const selfDeliveryOn = useSelfDeliveryOn();
  const feeId = useId();
  // S10: once the store has delivery methods, the old flat fee below no longer applies and is hidden.
  const [methodCount, setMethodCount] = useState<number | null>(null);
  const thresholdId = useId();

  const handleFeeChange = (val: string) => {
    if (val.trim() === "") {
      onChange({ delivery_fee_azn: null });
    } else {
      const num = parseFloat(val);
      onChange({ delivery_fee_azn: isNaN(num) ? null : Math.round(num * 100) / 100 });
    }
  };

  const handleThresholdChange = (val: string) => {
    if (val.trim() === "") {
      onChange({ free_delivery_threshold_azn: null });
    } else {
      const num = parseFloat(val);
      onChange({ free_delivery_threshold_azn: isNaN(num) ? null : Math.round(num * 100) / 100 });
    }
  };

  const fee = settings.delivery_fee_azn;
  const threshold = settings.free_delivery_threshold_azn;

  let summarySentence = "";
  if (fee === null) {
    summarySentence = t("Admin.Settings.deliveryExplanationNull");
  } else if (fee === 0) {
    summarySentence = t("Admin.Settings.deliveryExplanationZero");
  } else {
    if (threshold !== null && threshold > 0) {
      summarySentence = t("Admin.Settings.deliverySummaryWithThreshold")
        .replace("{fee}", fee.toFixed(2))
        .replace("{threshold}", threshold.toFixed(2));
    } else {
      summarySentence = t("Admin.Settings.deliverySummaryFlat").replace("{fee}", fee.toFixed(2));
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-6">
      <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">
        {t("Admin.Settings.deliverySettings")}
      </h2>

      <DeliveryMethodsSection onCountChange={setMethodCount} />

      {/* Unset, self-delivery is on only in a store with no courier (Q-10): the server says which. */}
      <DeliverySettingSwitch settingKey="delivery_self_delivery" labelKey="Admin.Delivery.selfDeliveryStep"
        hintKey="Admin.Delivery.selfDeliveryStepHint" defaultOn={selfDeliveryOn} />
      <DeliverySettingSwitch settingKey="delivery_preparing_step" labelKey="Admin.Delivery.preparingStep"
        hintKey="Admin.Delivery.preparingStepHint" defaultOn={false} />
      <DeliveryMaxAttemptsInput />
      <DeliverySettingSwitch settingKey="delivery_failed_owner_whatsapp" labelKey="Admin.Delivery.ownerWhatsappFailed"
        hintKey="Admin.Delivery.ownerWhatsappFailedHint" defaultOn={false} />

      {/* #617: the hours the customer picks after the day. */}
      <DeliverySlotsSection />

      {/* #714: days the store takes no new orders. */}
      <DeliveryClosedDaysSection />

      {methodCount === 0 && (<>
      <h3 className="font-semibold text-sm border-t border-border pt-4">{t("Admin.Delivery.legacyTitle")}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1" data-field="delivery_fee_azn">
          <label htmlFor={feeId} className="block text-[13px] font-medium text-foreground">
            {t("Admin.Settings.deliveryFeeLabel")}
          </label>
          <input
            id={feeId}
            type="number"
            step="0.01"
            min="0"
            value={fee === null ? "" : fee}
            onChange={(e) => handleFeeChange(e.target.value)}
            placeholder={t("Admin.Settings.deliveryFeePlaceholder")}
            className={`w-full min-h-11 rounded-[10px] border bg-background px-3 text-[15px] text-foreground placeholder:text-subtle transition-colors duration-200 ease-d hover:border-foreground/30 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20 ${
              errors.delivery_fee_azn ? "border-destructive" : "border-input"
            }`}
          />
          {errors.delivery_fee_azn && (
            <p className="text-destructive text-xs">{errors.delivery_fee_azn}</p>
          )}
        </div>

        <div className="space-y-1" data-field="free_delivery_threshold_azn">
          <label htmlFor={thresholdId} className="block text-[13px] font-medium text-foreground">
            {t("Admin.Settings.freeDeliveryThresholdLabel")}
          </label>
          <input
            id={thresholdId}
            type="number"
            step="0.01"
            min="0.01"
            value={threshold === null ? "" : threshold}
            onChange={(e) => handleThresholdChange(e.target.value)}
            placeholder={t("Admin.Settings.thresholdPlaceholder")}
            className={`w-full min-h-11 rounded-[10px] border bg-background px-3 text-[15px] text-foreground placeholder:text-subtle transition-colors duration-200 ease-d hover:border-foreground/30 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20 ${
              errors.free_delivery_threshold_azn ? "border-destructive" : "border-input"
            }`}
          />
          {errors.free_delivery_threshold_azn && (
            <p className="text-destructive text-xs">{errors.free_delivery_threshold_azn}</p>
          )}
        </div>
      </div>

      <div className="bg-muted/40 p-3 rounded-lg text-sm text-muted-foreground border border-border/50">
        <p className="font-medium text-foreground">{summarySentence}</p>
      </div>
      </>)}
    </div>
  );
}
