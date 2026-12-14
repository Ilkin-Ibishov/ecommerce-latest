import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CheckCircle2, Printer, PlusCircle } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";

interface ReceiptSale extends ReceiptSaleData {
  id: string;
}

export function ReceiptModal({
  saleId,
  tendered,
  change,
  onClose,
}: {
  saleId: string | null;
  tendered?: number | null;
  change?: number | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [sale, setSale] = useState<ReceiptSale | null>(null);
  const [shop, setShop] = useState<{ name: string; phone: string }>({ name: "", phone: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!saleId) return;
    let cancelled = false;
    setSale(null);
    setError(false);
    setLoading(true);
    Promise.all([
      adminFetch(apiUrl(`/admin/counter/sales/${saleId}`)).then((r) => {
        if (!r.ok) throw new Error("Failed to fetch sale");
        return r.json();
      }),
      apiFetch("/site-settings").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([s, settings]) => {
      if (cancelled) return;
      if (s && s.id === saleId) {
        setSale(s);
      } else {
        setError(true);
      }
      if (settings) {
        const name = typeof settings.store_name === "object"
          ? settings.store_name?.[locale] ?? Object.values(settings.store_name ?? {})[0]
          : settings.store_name;
        setShop({ name: String(name ?? ""), phone: String(settings.contact?.phone ?? "") });
      }
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setError(true);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [saleId, locale]);

  if (!saleId) return null;

  const isCurrentSale = sale && sale.id === saleId;

  return (
    <Dialog open={!!saleId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg text-green-600 dark:text-green-400">
            <CheckCircle2 className="h-5 w-5" />
            {t("Admin.Counter.saleCompletedTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("Admin.Counter.receiptDescription")}
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <div className="space-y-4 py-6 text-center">
            <p className="text-sm text-destructive">{t("Admin.Counter.receiptError")}</p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
            >
              {t("Admin.Counter.close")}
            </button>
          </div>
        ) : loading || !isCurrentSale ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t("Admin.Counter.loadingReceipt")}</p>
        ) : (
          <div className="space-y-4">
            <style>
              {`@media print {
                body * { visibility: hidden !important; }
                #inpage-receipt, #inpage-receipt * { visibility: visible !important; }
                #inpage-receipt {
                  position: fixed !important;
                  left: 0 !important;
                  top: 0 !important;
                  width: 80mm !important;
                  background: white !important;
                  color: black !important;
                  padding: 8px !important;
                  margin: 0 !important;
                  box-shadow: none !important;
                  border: none !important;
                }
              }`}
            </style>

            {/* Visual Receipt Paper View */}
            <ReceiptBody
              id="inpage-receipt"
              className="mx-auto max-w-[80mm] rounded-lg border border-border bg-muted/20 p-4 font-mono text-[12px] text-foreground print:bg-white print:text-black"
              sale={sale}
              shop={shop}
              locale={locale}
              tendered={tendered}
              change={change}
              labels={{
                defaultTitle: t("Admin.Counter.receiptDefaultTitle"),
                salePrefix: t("Admin.Counter.saleNumberPrefix"),
                voidedSuffix: t("Admin.Counter.voidedReceiptSuffix"),
                cashierLabel: t("Admin.Counter.cashierLabel"),
                inBox: t("Admin.GiftBoxes.inBox"),
                productFallback: t("Admin.Counter.productFallback"),
                discountLabel: t("Admin.Counter.discountLabel"),
                totalLabel: t("Admin.Counter.totalUpper"),
                depositLabel: t("Admin.Counter.receiptDepositLabel"),
                paidNowLabel: t("Admin.Counter.receiptPaidNowLabel"),
                paymentMethodLabel: t("Admin.Counter.paymentMethodReceiptLabel"),
          debtCustomerLabel: t("Admin.Counter.receiptDebtCustomer"),
                paymentMethods: {
                  cash: t("Admin.Counter.paymentCash"),
                  card: t("Admin.Counter.paymentCard"),
                  other: t("Admin.Counter.paymentOther"),
                  card_to_card: t("Admin.Counter.paymentCardToCard"),
                  debt: t("Admin.Counter.paymentDebt"),
                  split: t("Admin.Counter.paymentSplit"),
                },
                tenderedLabel: t("Admin.Counter.tenderedLabel"),
                changeLabel: t("Admin.Counter.changeLabel"),
                thankYou: t("Admin.Counter.thankYou"),
                currencyCode: "AZN",
                showLineCurrency: true,
              }}
            />

            {/* Action Buttons */}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary py-2.5 font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Printer className="h-4 w-4" />
                {t("Admin.Counter.printReceipt")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex items-center gap-1.5 rounded-lg border border-border px-4 py-2.5 font-medium hover:bg-muted"
              >
                <PlusCircle className="h-4 w-4" />
                {t("Admin.Counter.newSale")}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
