import { Link, useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { VariantSearch } from "@/components/admin/order-desk/VariantSearch";
import { OrderLinesEditor, addVariantLine, lineFromLookup } from "@/components/admin/order-desk/OrderLinesEditor";
import { useNewOrder, type ManualSource } from "./new-order/useNewOrder";
import { DeliveryPicker } from "@/components/delivery/DeliveryPicker";
import { feeOf } from "@/lib/delivery";

/** S9: a seller types a phone or WhatsApp order. It is saved confirmed, with stock held for it. */
export default function NewOrderPage() {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const form = useNewOrder((result) => {
    const query = result.customer_linked ? "?linked=1" : "";
    navigate(`/admin/orders/${result.order_id}${query}`);
  });
  const shownFee = form.serverTotals
    ? form.serverTotals.delivery_fee
    : form.method ? feeOf(form.method, form.subtotal).fee : undefined;
  const priceMoved = form.serverTotals !== null && Math.round(form.serverTotals.subtotal * 100) !== Math.round(form.subtotal * 100);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <Link href="/admin/orders" className="text-sm text-muted-foreground hover:text-foreground">
          {t("Admin.OrderDesk.backToOrders")}
        </Link>
        <h1 className="text-2xl font-bold">{t("Admin.OrderDesk.newOrderTitle")}</h1>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.submit();
        }}
        className="space-y-6"
      >
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="space-y-1">
            <p aria-hidden="true" className="text-sm font-medium">{t("Admin.OrderDesk.source")}</p>
            <SegmentedControl<ManualSource>
              aria-label={t("Admin.OrderDesk.source")}
              options={[
                { value: "phone", label: t("Admin.OrderDesk.sourcePhone") },
                { value: "whatsapp", label: t("Admin.OrderDesk.sourceWhatsapp") },
              ]}
              value={form.source}
              onValueChange={form.setSource}
            />
          </div>
          <Field label={t("Admin.OrderDesk.customerName")} required>
            <Input value={form.name} onChange={(e) => form.setName(e.target.value)} autoComplete="off" maxLength={200} />
          </Field>
          <Field label={t("Admin.OrderDesk.customerPhone")} hint={t("Admin.OrderDesk.phoneHint")} required>
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={form.phone}
              onChange={(e) => form.setPhone(e.target.value)}
              maxLength={30}
            />
          </Field>
          <Field label={t("Admin.OrderDesk.address")} required>
            <Textarea rows={2} value={form.address} onChange={(e) => form.setAddress(e.target.value)} maxLength={500} />
          </Field>
          <DeliveryPicker
            options={form.delivery}
            city={form.city}
            methodId={form.methodId}
            goods={form.subtotal}
            onCityChange={form.setCity}
            onMethodChange={form.setMethodId}
            disabled={form.saving}
          />
          <Field label={t("Admin.OrderDesk.notes")} hint={t("Admin.OrderDesk.notesHint")}>
            <Textarea rows={2} value={form.notes} onChange={(e) => form.setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </section>

        <section className="space-y-4 rounded-xl border border-border bg-card p-5" aria-labelledby="order-products">
          <h2 id="order-products" className="text-sm font-semibold">{t("Admin.OrderDesk.products")}</h2>
          <VariantSearch onPick={(item) => form.setLines(addVariantLine(form.lines, lineFromLookup(item)))} />
          <OrderLinesEditor lines={form.lines} onChange={form.setLines} disabled={form.saving} />
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between">
              <dt>{t("Admin.OrderDesk.subtotal")}</dt>
              <dd><Money value={form.serverTotals?.subtotal ?? form.subtotal} /></dd>
            </div>
            <div className="flex justify-between">
              <dt>{t("Admin.OrderDesk.deliveryFee")}</dt>
              <dd>
                {shownFee === undefined
                  ? <span className="text-muted-foreground">{t("Admin.OrderDesk.feeLater")}</span>
                  : shownFee === null
                    ? <span className="text-muted-foreground">{t("Admin.OrderDesk.feeNone")}</span>
                    : <Money value={shownFee} />}
              </dd>
            </div>
            {form.serverTotals && (
              <div className="flex justify-between font-semibold">
                <dt>{t("Admin.OrderDesk.total")}</dt>
                <dd><Money value={form.serverTotals.total} /></dd>
              </div>
            )}
          </dl>
        </section>

        {form.serverTotals && (
          <Notice tone="warning">{priceMoved ? t("Admin.OrderDesk.totalsChanged") : t("Admin.OrderDesk.feeCheck")}</Notice>
        )}
        {form.error && <Notice tone="danger">{form.error}</Notice>}

        <Button type="submit" size="md" disabled={form.saving}>
          {form.saving
            ? t("Admin.OrderDesk.saving")
            : form.serverTotals
              ? t("Admin.OrderDesk.saveWithTotals")
              : t("Admin.OrderDesk.save")}
        </Button>
      </form>
    </div>
  );
}
