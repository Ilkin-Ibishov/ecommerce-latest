import { Link } from "wouter";
import { BookmarkCheck, ClipboardCheck, Plus, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { formatMoney } from "./format";

import { dButtonVariants } from "@/components/ui/button";
interface Props {
  isAdmin: boolean;
  showTotals: boolean;
  productCount: number;
  totalValue: number;
  onNewDeposit: () => void;
}

/** Inventory title, a plain count/value line and the screen's actions (deposit is the main one). */
export function InventoryHeader({ isAdmin, showTotals, productCount, totalValue, onNewDeposit }: Props) {
  const { t } = useI18n();
  const subtitle = showTotals ? (
    <>
      {t("Admin.StockUi.inventory.count").replace("{count}", String(productCount))}
      {isAdmin && (
        <>
          {" · "}
          {t("Admin.Inventory.totalValue")}{" "}
          <span className="font-semibold text-foreground tabular-nums">{formatMoney(totalValue)}</span>{" "}
          <span className="text-subtle">({t("Admin.StockUi.inventory.valueHint")})</span>
        </>
      )}
    </>
  ) : undefined;

  return (
    <AdminPageHeader
      title={t("Admin.Inventory.title")}
      subtitle={subtitle}
      actions={
        <>
          {isAdmin && (
            <Link href="/admin/inventory/reorder" className={dButtonVariants({ variant: "outline" })}>
              <RotateCcw aria-hidden="true" />
              {t("Admin.Inventory.viewReorder")}
            </Link>
          )}
          <Link href="/admin/reservations" className={dButtonVariants({ variant: "outline" })}>
            <BookmarkCheck aria-hidden="true" />
            {t("Admin.Inventory.depositsHolds")}
          </Link>
          <Link href="/admin/stocktakes" className={dButtonVariants({ variant: "outline" })}>
            <ClipboardCheck aria-hidden="true" />
            {t("Admin.Inventory.physicalStocktake")}
          </Link>
          <button type="button" onClick={onNewDeposit} className={dButtonVariants()}>
            <Plus aria-hidden="true" />
            {t("Admin.Inventory.newDeposit")}
          </button>
        </>
      }
    />
  );
}
