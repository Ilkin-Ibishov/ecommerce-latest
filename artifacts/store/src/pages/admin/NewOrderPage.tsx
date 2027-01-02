import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { VariantSearch } from "@/components/admin/order-desk/VariantSearch";
import { PastCustomerSearch } from "@/components/admin/order-desk/PastCustomerSearch";
import { OrderLinesEditor, addVariantLine, lineFromLookup } from "@/components/admin/order-desk/OrderLinesEditor";
import { useNewOrder, type ManualSource } from "./new-order/useNewOrder";
import { DeliveryPicker } from "@/components/delivery/DeliveryPicker";
import { DeliveryKindPicker } from "@/components/delivery/DeliveryKindPicker";
import { DeliveryTimePicker } from "@/components/delivery/DeliveryTimePicker";
import { LocationLinkField } from "@/components/admin/order-desk/LocationLinkField";
import { AddressDetailsFields } from "@/components/delivery/AddressDetailsFields";
import { feeOf } from "@/lib/delivery";
import { DeliveryWindowFields } from "@/components/delivery/DeliveryWindowFields";
import { formatDeliveryWindow } from "@/lib/delivery-time";
import { cn } from "@/lib/utils";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";

import { dButtonVariants } from "@/components/ui/button";
import { D_PANEL, D_PANEL_MUTED, D_PANEL_TITLE } from "@/lib/design/d-classes";
/** S9: a seller types a manual order. It is saved confirmed, with stock held for it. */
export default function NewOrderPage() {
  const { t, locale } = useI18n();
  const [, navigate] = useLocation();
  const form = useNewOrder((result) => {
    const query = result.customer_linked ? "?linked=1" : "";
    navigate(`/admin/orders/${result.order_id}${query}`);
  });
  const shownFee = form.serverTotals
    ? form.serverTotals.delivery_fee
    : form.method ? feeOf(form.method, form.subtotal).fee : undefined;
  const { delivery } = form;
  const priceMoved = form.serverTotals !== null && Math.round(form.serverTotals.subtotal * 100) !== Math.round(form.subtotal * 100);
  // Four chips fit one row on a wide screen. On a phone, two columns keep "Telefon zəngi" on one line.
  const [chipColumns, setChipColumns] = useState(4);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const narrow = window.matchMedia("(max-width: 639px)");
    const apply = () => setChipColumns(narrow.matches ? 2 : 4);
    apply();
    narrow.addEventListener("change", apply);
    return () => narrow.removeEventListener("change", apply);
  }, []);

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/orders", label: t("Admin.OrderDesk.backToOrders") }}
        title={t("Admin.OrderDesk.newOrderTitle")}
        subtitle={t("Admin.SellUi.newOrderSubtitle")}
      />

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.submit();
        }}
        className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]"
      >
        <div className="min-w-0 space-y-5 md:space-y-6">
        <section className={cn(D_PANEL, "space-y-4")} aria-labelledby="order-customer">
          <h2 id="order-customer" className={D_PANEL_TITLE}>{t("Admin.SellUi.customerSection")}</h2>
          <div className="space-y-2">
            <p aria-hidden="true" className="text-sm font-medium text-ink">{t("Admin.OrderDesk.source")}</p>
            <SegmentedControl<ManualSource>
              aria-label={t("Admin.OrderDesk.source")}
              options={[
                { value: "instagram", label: t("Admin.OrderDesk.sourceInstagram") },
                { value: "whatsapp", label: t("Admin.OrderDesk.sourceWhatsapp") },
                { value: "phone", label: t("Admin.OrderDesk.sourcePhone") },
                { value: "other", label: t("Admin.OrderDesk.sourceOther") },
              ]}
              value={form.source}
              onValueChange={form.setSource}
              columns={chipColumns}
              className="max-w-xl"
            />
          </div>
          {/* #930: a repeat customer is picked from the store's earlier orders; the fields stay editable. */}
          <PastCustomerSearch onPick={form.pickCustomer} disabled={form.saving} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Admin.OrderDesk.customerName")} required>
              <Input value={form.name} onChange={(e) => form.setName(e.target.value)} autoComplete="off" maxLength={200} />
            </Field>
            <Field label={t("Admin.OrderDesk.customerPhone")} hint={t("Admin.OrderDesk.phoneHint")} error={form.phoneError} required>
              <Input
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={form.phone}
                onChange={(e) => form.setPhone(e.target.value)}
                maxLength={30}
              />
            </Field>
          </div>
          {/* #508: how and when, the same questions and rules as checkout. */}
          {delivery.asksWay && (
            <DeliveryKindPicker value={delivery.way} onChange={form.setWay} labels={{
              legend: t("Admin.OrderDesk.howLegend"), pickup: t("Admin.OrderDesk.wayPickup"), delivery: t("Admin.OrderDesk.wayDelivery"),
            }} />
          )}
          {delivery.way !== "" && !delivery.onlyPickup && (
            <DeliveryPicker
              withoutCity={delivery.isPickup}
              options={delivery.options}
              city={delivery.city}
              methodId={delivery.methodId}
              goods={form.subtotal}
              onCityChange={form.setCity}
              onMethodChange={form.setMethodId}
              disabled={form.saving}
            />
          )}
          {delivery.asksAddress && (
            <>
              <Field label={t("Admin.OrderDesk.address")} required>
                <Textarea rows={2} value={form.address} onChange={(e) => form.setAddress(e.target.value)} maxLength={500} />
              </Field>
              <AddressDetailsFields idPrefix="new-order" value={form.details} onChange={form.setDetails} />
              <LocationLinkField value={form.pin} onChange={form.setPin} address={form.address} disabled={form.saving} />
            </>
          )}
          {form.method && (
            <DeliveryTimePicker value={delivery.time} onChange={form.setTime} days={delivery.days} legend={t("Admin.OrderDesk.whenLegend")}
              asapWindow={formatDeliveryWindow(form.method.promised_from, form.method.promised_to, locale)} />
          )}
          {/* #614: a store without methods types the agreed day; otherwise only hours for the chosen day. */}
          {!delivery.options.hasMethods && !delivery.options.loading && (
            <DeliveryWindowFields value={form.windowInput} onChange={form.setWindowInput} disabled={form.saving} allowClear />
          )}
          {form.method && delivery.time.choice === "date" && delivery.time.date && (
            <DeliveryWindowFields value={form.windowInput} onChange={form.setWindowInput} disabled={form.saving} allowClear fixedDay
              hint={t("Admin.OrderDesk.agreedHoursHint")} />
          )}
          <Field label={t("Admin.OrderDesk.notes")} hint={t("Admin.OrderDesk.notesHint")}>
            <Textarea rows={2} value={form.notes} onChange={(e) => form.setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </section>

        <section className={cn(D_PANEL, "space-y-4")} aria-labelledby="order-products">
          <h2 id="order-products" className={D_PANEL_TITLE}>{t("Admin.OrderDesk.products")}</h2>
          <VariantSearch onPick={(item) => form.setLines(addVariantLine(form.lines, lineFromLookup(item)))} />
          <OrderLinesEditor lines={form.lines} onChange={form.setLines} disabled={form.saving} />
        </section>
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-6">
          <section className={cn(D_PANEL_MUTED, "space-y-3")} aria-labelledby="order-totals">
            <h2 id="order-totals" className={D_PANEL_TITLE}>{t("Admin.SellUi.summarySection")}</h2>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t("Admin.OrderDesk.subtotal")}</dt>
                <dd><Money value={form.serverTotals?.subtotal ?? form.subtotal} className="text-ink" /></dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t("Admin.OrderDesk.deliveryFee")}</dt>
                <dd className="text-right">
                  {shownFee === undefined
                    ? <span className="text-muted-foreground">{t("Admin.OrderDesk.feeLater")}</span>
                    : shownFee === null
                      ? <span className="text-muted-foreground">{t("Admin.OrderDesk.feeNone")}</span>
                      : <Money value={shownFee} className="text-ink" />}
                </dd>
              </div>
              {form.serverTotals && (
                <div className="flex items-baseline justify-between gap-3 border-t border-input pt-3 text-base font-semibold text-ink">
                  <dt>{t("Admin.OrderDesk.total")}</dt>
                  <dd className="d-pop text-lg"><Money value={form.serverTotals.total} /></dd>
                </div>
              )}
            </dl>
          </section>

          {form.serverTotals && (
            <Notice tone="warning">{priceMoved ? t("Admin.OrderDesk.totalsChanged") : t("Admin.OrderDesk.feeCheck")}</Notice>
          )}
          {form.error && <Notice tone="danger">{form.error}</Notice>}
        </aside>

        <StickyActionBar inlineFrom="md" className="flex items-center gap-2 lg:col-start-2 lg:-mt-1">
          <button type="submit" disabled={form.saving} className={cn(dButtonVariants(), "min-h-12 w-full text-base md:min-h-12")}>
            {form.saving
              ? t("Admin.OrderDesk.saving")
              : form.serverTotals
                ? t("Admin.OrderDesk.saveWithTotals")
                : t("Admin.OrderDesk.save")}
          </button>
        </StickyActionBar>
      </form>
    </div>
  );
}
