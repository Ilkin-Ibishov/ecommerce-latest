import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { AddressDetailsFields } from "@/components/delivery/AddressDetailsFields";
import { LocationLinkField } from "@/components/admin/order-desk/LocationLinkField";
import { formatDateTime } from "@/lib/format-date";
import { useOrderAddressChange, type AddressChangeError } from "./useOrderAddressChange";
import { OrderAddressText } from "./OrderAddressText";

const FINISHED = new Set(["delivered", "refused_at_delivery", "cancelled"]);
const AFTER_DISPATCH = new Set(["shipped", "delivery_failed"]);
const ERROR_KEYS = {
  address_change_owner_only: "Admin.OrderDesk.addressOwnerOnly",
  reason_required: "Admin.OrderDesk.addressReasonRequired",
  order_finished: "Admin.OrderDesk.addressFinished",
  failed: "Admin.OrderDesk.addressFailed",
} as const satisfies Record<Exclude<AddressChangeError, null>, string>;
const KIND_KEYS = {
  staff: "Admin.OrderDesk.addressBySeller",
  owner: "Admin.OrderDesk.addressByOwner",
  courier: "Admin.OrderDesk.addressByCourier",
} as const;

type Order = Record<string, unknown> & { id: string; status: string; is_pickup?: boolean | null; delivery_address?: string | null };

/**
 * #504 (spec 12.2 FR-21, audit AU-01): change the delivery address, details and pin after ordering. Sellers until the
 * order is shipped; after that the owner only, with a reason. The history lists every change, the courier's pin fixes
 * included. The customer's saved addresses are not changed.
 */
// #541 (§4.3): PATCH /admin/orders/:id/address needs orders.manage; after dispatch also orders.cancel.
export function OrderAddressPanel({ order, canChangeAddress, changesAfterDispatch, onSaved }: {
  order: Order; canChangeAddress: boolean; changesAfterDispatch: boolean; onSaved: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const form = useOrderAddressChange(order, onSaved);
  if (order.is_pickup) return null;
  const finished = FINISHED.has(order.status);
  const afterDispatch = AFTER_DISPATCH.has(order.status);
  const canChange = canChangeAddress && !finished && (!afterDispatch || changesAfterDispatch);

  return (
    <section aria-labelledby="order-address" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6 no-print">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="order-address" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDesk.addressTitle")}</h2>
        {canChange && !open && (
          <Button type="button" variant="outline" onClick={() => { form.reset(); setOpen(true); }}>{t("Admin.OrderDesk.addressChange")}</Button>
        )}
      </div>
      {/* The current address, so this panel is never an empty box with only a button (#627). */}
      {!open && <p className="text-sm text-ink"><OrderAddressText order={order} /></p>}
      {canChangeAddress && !finished && afterDispatch && !changesAfterDispatch && <p className="text-sm text-muted-foreground">{t("Admin.OrderDesk.addressOwnerOnly")}</p>}
      {open && (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); void form.save().then((ok) => { if (ok) setOpen(false); }); }}
        >
          <Field label={t("Admin.OrderDesk.address")} required>
            <Textarea rows={2} value={form.address} maxLength={500} onChange={(e) => form.setAddress(e.target.value)} />
          </Field>
          <p className="-mt-2 text-xs text-muted-foreground">{t("Admin.OrderDesk.addressNewPlaceHint")}</p>
          <AddressDetailsFields idPrefix="order-address" value={form.details} onChange={form.setDetails} />
          <LocationLinkField value={form.pin} onChange={form.setPin} address={form.address} disabled={form.saving} />
          {afterDispatch && (
            <Field label={t("Admin.OrderDesk.addressReason")} hint={t("Admin.OrderDesk.addressReasonHint")} required>
              <Input value={form.reason} maxLength={500} onChange={(e) => form.setReason(e.target.value)} />
            </Field>
          )}
          {form.error && <Notice tone="danger">{t(ERROR_KEYS[form.error])}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={form.saving || !form.dirty || !form.address.trim() || (afterDispatch && !form.reason.trim())}>
              {t("Admin.OrderDesk.addressSave")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t("Admin.OrderDesk.addressCancel")}</Button>
          </div>
        </form>
      )}
      {form.history.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-ink">{t("Admin.OrderDesk.addressHistory")}</h3>
          <ul className="divide-y divide-border text-sm">
            {form.history.map((row) => (
              <li key={row.id} className="py-2">
                <p className="text-muted-foreground">
                  <span className="tabular">{formatDateTime(row.changed_at)}</span> · {t(KIND_KEYS[row.kind])}
                </p>
                {row.kind === "courier" ? (
                  <p className="text-ink">{t("Admin.OrderDesk.addressCourierPin")}</p>
                ) : (
                  <p className="text-ink">
                    <span className="text-muted-foreground line-through">{row.old_value?.delivery_address}</span>
                    {" → "}{row.new_value?.delivery_address}
                  </p>
                )}
                {row.reason && <p className="text-muted-foreground">{row.reason}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
