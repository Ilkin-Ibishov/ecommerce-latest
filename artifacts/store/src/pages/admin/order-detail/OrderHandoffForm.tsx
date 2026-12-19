import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface HandoffOrder {
  id: string;
  status: string;
  delivery_kind?: string | null;
  carrier_name?: string | null;
  tracking_ref?: string | null;
  carrier_cost_azn?: number | string | null;
}

/**
 * #495 (spec FR-03): a Bolt, Wolt or post order goes on the way when the seller hands it to the service. The service
 * name may stay empty (the method's default is used); post needs a tracking number. Once on the way it shows who
 * took it and the tracking number.
 */
export function OrderHandoffForm({ order, busy, onSubmit }: {
  order: HandoffOrder;
  busy: boolean;
  onSubmit: (body: { carrier_name?: string; tracking_ref?: string; carrier_cost_azn?: number }) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(order.carrier_name ?? "");
  const [tracking, setTracking] = useState(order.tracking_ref ?? "");
  const [cost, setCost] = useState("");
  const isPost = order.delivery_kind === "post";
  const costNumber = cost.trim() === "" ? undefined : Number(cost.replace(",", "."));
  const costInvalid = costNumber !== undefined && (!Number.isFinite(costNumber) || costNumber < 0);

  if (order.status !== "ready_for_dispatch") {
    if (!order.carrier_name) return null;
    return (
      <dl className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">{t("Admin.Delivery.handoffCarrier")}</dt><dd>{order.carrier_name}</dd></div>
        {order.tracking_ref && (
          <div><dt className="text-muted-foreground">{t("Admin.Delivery.handoffTracking")}</dt><dd className="font-mono">{order.tracking_ref}</dd></div>
        )}
        {order.carrier_cost_azn != null && (
          <div><dt className="text-muted-foreground">{t("Admin.Delivery.handoffCost")}</dt><dd>{Number(order.carrier_cost_azn).toFixed(2)} ₼</dd></div>
        )}
      </dl>
    );
  }

  return (
    <form
      className="flex flex-wrap items-end gap-3 no-print"
      onSubmit={(e) => {
        e.preventDefault();
        if (costInvalid || (isPost && !tracking.trim())) return;
        onSubmit({
          ...(name.trim() ? { carrier_name: name.trim() } : {}),
          ...(tracking.trim() ? { tracking_ref: tracking.trim() } : {}),
          ...(costNumber !== undefined ? { carrier_cost_azn: Math.round(costNumber * 100) / 100 } : {}),
        });
      }}
    >
      <Field label={t("Admin.Delivery.handoffCarrier")} hint={t("Admin.Delivery.handoffCarrierHint")} className="min-w-48 flex-1">
        <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} disabled={busy} />
      </Field>
      {isPost && (
        <Field label={t("Admin.Delivery.handoffTracking")} required className="min-w-48 flex-1">
          <Input value={tracking} maxLength={100} onChange={(e) => setTracking(e.target.value)} disabled={busy} />
        </Field>
      )}
      <Field label={t("Admin.Delivery.handoffCost")} hint={t("Admin.Delivery.handoffCostHint")}
        error={costInvalid ? t("Admin.Delivery.handoffCostInvalid") : undefined} className="w-40">
        <Input value={cost} inputMode="decimal" onChange={(e) => setCost(e.target.value)} disabled={busy} />
      </Field>
      <Button type="submit" disabled={busy || costInvalid || (isPost && !tracking.trim())}>
        {t("Admin.Delivery.handoffSubmit")}
      </Button>
    </form>
  );
}
