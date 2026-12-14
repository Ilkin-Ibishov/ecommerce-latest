import { Link } from "wouter";
import { BookmarkCheck, ClipboardCheck, Plus, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { StockPageHeader } from "@/components/admin/stock-ui/StockPageHeader";
import { dBtnPrimary, dBtnSecondary } from "@/components/admin/stock-ui/d-styles";
import { formatMoney } from "./format";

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
    <StockPageHeader
      title={t("Admin.Inventory.title")}
      subtitle={subtitle}
      actions={
        <>
          {isAdmin && (
            <Link href="/admin/inventory/reorder" className={dBtnSecondary}>
              <RotateCcw aria-hidden="true" />
              {t("Admin.Inventory.viewReorder")}
            </Link>
          )}
          <Link href="/admin/reservations" className={dBtnSecondary}>
            <BookmarkCheck aria-hidden="true" />
            {t("Admin.Inventory.depositsHolds")}
          </Link>
          <Link href="/admin/stocktakes" className={dBtnSecondary}>
            <ClipboardCheck aria-hidden="true" />
            {t("Admin.Inventory.physicalStocktake")}
          </Link>
          <button type="button" onClick={onNewDeposit} className={dBtnPrimary}>
            <Plus aria-hidden="true" />
            {t("Admin.Inventory.newDeposit")}
          </button>
        </>
      }
    />
  );
}
