import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { VariantSearch } from "@/components/admin/order-desk/VariantSearch";
import { OrderLinesEditor, addVariantLine, lineFromLookup } from "@/components/admin/order-desk/OrderLinesEditor";
import { useOrderEdit, type EditableOrder } from "./useOrderEdit";
import { DeliveryPicker } from "@/components/delivery/DeliveryPicker";
import { linesSubtotal } from "@/components/admin/order-desk/OrderLinesEditor";
import { PackingEditFields, usePackingEdit } from "./PackingEditFields";

const EDITABLE = ["pending", "phone_verified"];
const PACKING = ["preparing", "ready_for_dispatch"];

/** Whether the edit panel shows for this order and this user (one rule, also used by the phone "⋯" line). */
export function orderEditShows(order: { status: string; stock_taken_at_placement?: unknown }, isOwner: boolean): boolean {
  return EDITABLE.includes(order.status) || (PACKING.includes(order.status) && !order.stock_taken_at_placement && isOwner);
}

/**
 * S9: change the customer's details, items and quantities until a courier is assigned (rules §4). #499: while the
 * order is packed (preparing, ready_for_dispatch) the owner changes only the items, with a reason and the customer's yes.
 */
export function OrderEditPanel({ order, isOwner, onSaved }: { order: EditableOrder & { status: string }; isOwner: boolean; onSaved: () => void }) {
  const { t } = useI18n();
  const edit = useOrderEdit(order, onSaved);
  const packing = usePackingEdit();
  const atPacking = PACKING.includes(order.status);
  const legacy = Boolean(order.stock_taken_at_placement);
  // A change at packing writes stock off, so it is the owner's (roles table).
  if (!orderEditShows(order, isOwner)) return null;
  const canSave = atPacking
    ? edit.linesDirty && edit.preview !== null && edit.lines.length > 0 && packing.ready
    : edit.moneyDirty ? edit.preview !== null && edit.lines.length > 0 : edit.contactChanged;

  return (
    <section aria-labelledby="order-edit" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6 no-print">
      <div className="space-y-1">
        <h2 id="order-edit" className="text-base font-semibold tracking-[-0.01em] text-ink">{t(atPacking ? "Admin.OrderDesk.packingTitle" : "Admin.OrderDesk.editTitle")}</h2>
        <p className="text-xs text-muted-foreground">
          {atPacking ? t("Admin.OrderDesk.packingHint") : legacy ? t("Admin.OrderDesk.legacyLines") : t("Admin.OrderDesk.editHint")}
        </p>
      </div>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void edit.save(atPacking ? packing.body() : undefined);
        }}
        className="space-y-4"
      >
        {!atPacking && (<>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Admin.OrderDesk.customerName")} required>
            <Input value={edit.name} onChange={(e) => edit.setName(e.target.value)} maxLength={200} autoComplete="off" />
          </Field>
          <Field label={t("Admin.OrderDesk.customerPhone")} error={edit.phoneError} required>
            <Input type="tel" inputMode="tel" value={edit.phone} onChange={(e) => edit.setPhone(e.target.value)} maxLength={30} autoComplete="off" />
          </Field>
        </div>
        <Field label={t("Admin.OrderDesk.address")} required>
          <Textarea rows={2} value={edit.address} onChange={(e) => edit.setAddress(e.target.value)} maxLength={500} />
        </Field>
        <Field label={t("Admin.OrderDesk.notes")}>
          <Textarea rows={2} value={edit.notes} onChange={(e) => edit.setNotes(e.target.value)} maxLength={1000} />
        </Field>

        </>)}
        {!legacy && !atPacking && (
          <DeliveryPicker
            options={edit.delivery}
            city={edit.city}
            methodId={edit.methodId}
            goods={linesSubtotal(edit.lines)}
            onCityChange={edit.setCity}
            onMethodChange={edit.setMethodId}
            disabled={edit.busy}
          />
        )}
        {!legacy && (
          <div className="space-y-3">
            <OrderLinesEditor lines={edit.lines} onChange={edit.setLines} disabled={edit.busy} />
            <VariantSearch onPick={(item) => edit.setLines(addVariantLine(edit.lines, lineFromLookup(item)))} />
            {edit.moneyDirty && (
              <Button type="button" variant="outline" onClick={() => void edit.checkTotal()} disabled={edit.busy || !edit.lines.length}>
                {t("Admin.OrderDesk.checkTotal")}
              </Button>
            )}
            {edit.preview && (
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt>{t("Admin.OrderDesk.oldTotal")}</dt>
                  <dd><Money value={edit.preview.old_total} /></dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt>{t("Admin.OrderDesk.newTotal")}</dt>
                  <dd><Money value={edit.preview.new_total} /></dd>
                </div>
              </dl>
            )}
            {edit.preview?.reconfirm && (
              <Notice tone="warning">{t(atPacking ? "Admin.OrderDesk.packingReconfirm" : "Admin.OrderDesk.reconfirmWarn")}</Notice>
            )}
          </div>
        )}
        {atPacking && <PackingEditFields packing={packing} disabled={edit.busy} />}

        {edit.error && <Notice tone="danger">{edit.error}</Notice>}
        {edit.done && <Notice tone="success">{edit.done}</Notice>}
        <Button type="submit" variant="secondary" disabled={edit.busy || !canSave}>
          {edit.busy
            ? t("Admin.OrderDesk.saving")
            : edit.moneyDirty ? t("Admin.OrderDesk.saveChanges") : t("Admin.OrderDesk.saveContact")}
        </Button>
      </form>
    </section>
  );
}
