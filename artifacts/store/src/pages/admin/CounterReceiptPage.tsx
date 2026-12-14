import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";
import { useI18n } from "@/lib/i18n/context";

// A plain receipt (M3 spec §11): a view of the sale document, printed by the browser on narrow
// paper. No fiscal fields; if the accountant's written answer adds any, they go here only.
export default function CounterReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const [sale, setSale] = useState<ReceiptSaleData | null>(null);
  const [shop, setShop] = useState<{ name: string; phone: string }>({ name: "", phone: "" });

  useEffect(() => {
    adminFetch(apiUrl(`/admin/counter/sales/${id}`)).then((r) => (r.ok ? r.json() : null)).then(setSale).catch(() => {});
    apiFetch("/site-settings").then((r) => (r.ok ? r.json() : null)).then((s) => {
      if (!s) return;
      const name = typeof s.store_name === "object" ? s.store_name?.az ?? Object.values(s.store_name ?? {})[0] : s.store_name;
      setShop({ name: String(name ?? ""), phone: String(s.contact?.phone ?? "") });
    }).catch(() => {});
  }, [id]);

  if (!sale) return <p className="p-6 text-muted-foreground">{t("Admin.Common.loading")}</p>;

  return (
    <div className="mx-auto max-w-[80mm] bg-white p-4 font-mono text-[12px] text-black print:p-0">
      <style>{"@media print { body * { visibility: hidden; } #receipt, #receipt * { visibility: visible; } #receipt { position: absolute; left: 0; top: 0; width: 80mm; } }"}</style>
      <ReceiptBody
        id="receipt"
        sale={sale}
        shop={shop}
        locale={locale}
        labels={{
          defaultTitle: "",
          salePrefix: t("Admin.Counter.saleNumberPrefix"),
          voidedSuffix: t("Admin.Counter.voidedReceiptSuffix"),
          cashierLabel: t("Admin.Counter.cashierLabel"),
          inBox: t("Admin.GiftBoxes.inBox"),
          productFallback: "",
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
          thankYou: t("Admin.Counter.thankYou"),
          currencyCode: "AZN",
          showLineCurrency: false,
        }}
      />
      {sale.status === "posted" && (
        <Link href={`/admin/returns/new?sale=${sale.sale_number}`} className="mt-4 block w-full rounded border border-black py-2 text-center font-sans print:hidden">
          {t("Admin.Returns.returnAction")}
        </Link>
      )}
      <button type="button" onClick={() => window.print()} className="mt-4 w-full rounded bg-black py-2 font-sans text-white print:hidden">{t("Admin.Counter.printReceipt")}</button>
    </div>
  );
}
