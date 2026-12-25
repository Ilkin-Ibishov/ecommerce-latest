import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";

export type UsageRow = { type: string; this_month: number; last_month: number };

const USAGE_TYPE_KEYS: Record<string, MessageKey> = {
  shipped: "Admin.Settings.whatsappUsageTypeShipped",
  status_changed_old: "Admin.Settings.whatsappUsageTypeOldStatus",
  otp_code: "Admin.Settings.whatsappUsageTypeOtp",
  owner_delivery_failed: "Admin.Settings.whatsappUsageTypeOwner",
  order_confirmed: "Admin.Settings.whatsappUsageTypeOrderConfirmed",
  delivery_fee_set: "Admin.Settings.whatsappUsageTypeDeliveryFee",
};

export function WhatsAppUsageTable({ usage }: { usage: UsageRow[] }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-foreground">{t("Admin.Settings.whatsappUsageTitle")}</h3>
      {usage.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappUsageEmpty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">{t("Admin.Settings.whatsappUsageType")}</th>
                <th scope="col" className="py-2 px-2 text-right font-medium">{t("Admin.Settings.whatsappUsageThisMonth")}</th>
                <th scope="col" className="py-2 pl-2 text-right font-medium">{t("Admin.Settings.whatsappUsageLastMonth")}</th>
              </tr>
            </thead>
            <tbody>
              {usage.map((row) => {
                const key = USAGE_TYPE_KEYS[row.type];
                return (
                  <tr key={row.type} className="border-b border-border last:border-0">
                    <td className="py-2 pr-4 text-foreground">{key ? t(key) : row.type}</td>
                    <td className="py-2 px-2 text-right tabular">{row.this_month}</td>
                    <td className="py-2 pl-2 text-right tabular text-muted-foreground">{row.last_month}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
