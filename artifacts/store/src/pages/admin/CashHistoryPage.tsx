import { useState } from "react";
import { SellPageHeader } from "@/components/admin/sell-ui/SellPageHeader";
import { useI18n } from "@/lib/i18n/context";
import { CashClosesTable } from "@/components/admin/cash/history/CashClosesTable";
import { CashMovementsTable } from "@/components/admin/cash/history/CashMovementsTable";
import { CourierHandoversTable } from "@/components/admin/cash/history/CourierHandoversTable";
import { CourierDebtsTable } from "@/components/admin/cash/history/CourierDebtsTable";

// "Kassa tarixçəsi" (S7, owner only): closes to approve, movements to reverse, courier hand-overs to confirm
// or reopen, and couriers' cash debt. A hand-over change moves the debt, so those two lists reload together.
export default function CashHistoryPage() {
  const { t } = useI18n();
  const [courierTick, setCourierTick] = useState(0);
  const bump = () => setCourierTick((n) => n + 1);
  return (
    <div className="space-y-8">
      <SellPageHeader back={{ href: "/admin/cash", label: t("Admin.Cash.title") }} title={t("Admin.Cash.historyTitle")} subtitle={t("Admin.SellUi.cashHistorySubtitle")} />
      <CashClosesTable />
      <CashMovementsTable />
      <CourierHandoversTable refreshKey={courierTick} onChanged={bump} />
      <CourierDebtsTable refreshKey={courierTick} onChanged={bump} />
    </div>
  );
}
