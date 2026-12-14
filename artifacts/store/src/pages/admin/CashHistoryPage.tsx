import { useState } from "react";
import { Link } from "wouter";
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
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Cash.historyTitle")}</h1>
        <Link href="/admin/cash" className="text-sm text-brand underline">{t("Admin.Cash.title")}</Link>
      </div>
      <CashClosesTable />
      <CashMovementsTable />
      <CourierHandoversTable refreshKey={courierTick} onChanged={bump} />
      <CourierDebtsTable refreshKey={courierTick} onChanged={bump} />
    </div>
  );
}
