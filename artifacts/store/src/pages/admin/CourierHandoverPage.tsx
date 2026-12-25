import { useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { toCents } from "@/components/admin/counter/payments";
import { cashGet, cashPost, newClientKey, whatsappLink } from "@/components/admin/cash/cash-api";
import { formatDateTime } from "@/lib/format-date";
import { formatAzn } from "@/lib/format-money";
import { MobileRows } from "@/components/admin/MobileRows";
import { fetchCourierHeld, type CourierHeld } from "@/components/admin/cash/courier-held";
import { CourierOrdersTable, type Selection, type SettleOrder } from "@/components/admin/cash/CourierOrdersTable";
import { useCashAction } from "@/components/admin/cash/use-cash-action";

interface Courier { courier_id: string; full_name: string; phone: string | null }
interface HandoverResult {
  status: "waiting_owner" | "confirmed"; shortfall: number; cash_amount: number; card_amount: number; accepted_at: string;
  // Owner only (a seller's answer leaves them out).
  debt_paid?: number; extra_amount?: number;
}

// "Kuryerdən pul qəbulu" (S7 AC 14-18, issue #280): the owner or a seller takes a courier's money for delivered
// orders. Short cash becomes the courier's debt, extra cash pays that debt first; a seller's hand-over waits
// for the owner. A resend keeps its key, so a lost answer never records the hand-over twice.
export default function CourierHandoverPage() {
  const { t } = useI18n();
  const { can } = useAdminRole();
  // #541: the shortfall, debt and extra notes are money details (money.view); saving needs counter.manage.
  const seesMoney = can("money.view");
  const [couriers, setCouriers] = useState<Courier[]>([]);
  // Pul v2: "Təhvil al" on Alınacaq pul opens this page with that courier picked (?courier=<id>).
  const picked = new URLSearchParams(useSearch()).get("courier") ?? "";
  const [courier, setCourier] = useState(picked);
  const [orders, setOrders] = useState<SettleOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [selection, setSelectionRaw] = useState<Selection>({});
  const [cash, setCashRaw] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newClientKey);
  const [tick, setTick] = useState(0);
  const [receipt, setReceipt] = useState<string | null>(null);
  const { busy, message, setMessage, run } = useCashAction();
  const formRef = useRef<HTMLElement>(null);
  const setSelection = (s: Selection) => { setSelectionRaw(s); setKey(newClientKey()); };
  const setCash = (v: string) => { setCashRaw(v); setKey(newClientKey()); };

  // Pul audit 2026-12-24: before a courier is picked, the page lists what each one holds, biggest first, so the owner
  // sees whom to call; a tap picks that courier. Sellers without money.view see only the list of names.
  const [held, setHeld] = useState<CourierHeld[] | null>(null);
  useEffect(() => {
    cashGet<{ items: Courier[] }>("/admin/couriers/cash").then((r) => setCouriers(r.items)).catch(() => setCouriers([]));
  }, []);
  useEffect(() => {
    if (courier || !seesMoney) return;
    fetchCourierHeld().then((r) => setHeld(r.items)).catch(() => setHeld(null));
  }, [courier, seesMoney, tick]);
  useEffect(() => {
    setSelectionRaw({});
    setOrders([]);
    if (!courier) return;
    setLoading(true);
    cashGet<{ items: SettleOrder[] }>(`/admin/couriers/${courier}/orders-to-settle`)
      .then((r) => setOrders(r.items))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [courier, tick]);

  const lines = Object.entries(selection).filter((e): e is [string, "cash" | "card"] => e[1] !== undefined);
  const expected = useMemo(() => lines.reduce((sum, [id, m]) =>
    m === "cash" ? sum + Math.round((orders.find((o) => o.order_id === id)?.due ?? 0) * 100) : sum, 0) / 100, [lines, orders]);
  const cents = toCents(cash);
  const ready = courier !== "" && lines.length > 0 && cents !== null;
  const save = () => run(() => cashPost<HandoverResult>("/admin/courier-handovers", {
    courier_id: courier, orders: lines.map(([order_id, method]) => ({ order_id, method })),
    cash_amount: (cents ?? 0) / 100, client_key: key, ...(note.trim() ? { note: note.trim() } : {}),
  }), (r) => {
    const text = t("Admin.Cash.receiptText").replace("{date}", formatDateTime(r.accepted_at))
      .replace("{orders}", String(lines.length)).replace("{cash}", r.cash_amount.toFixed(2)).replace("{card}", r.card_amount.toFixed(2));
    setReceipt(whatsappLink(couriers.find((c) => c.courier_id === courier)?.phone, text));
    setCashRaw("");
    setNote("");
    setKey(newClientKey());
    setTick((n) => n + 1);
    const saved = r.status === "waiting_owner" ? t("Admin.Cash.handoverWaits") : t("Admin.Cash.handoverSaved");
    const azn = formatAzn;
    const notes = seesMoney ? [
      r.shortfall > 0 ? t("Admin.Cash.handoverShortfall").replace("{amount}", azn(r.shortfall)) : "",
      (r.debt_paid ?? 0) > 0 ? t("Admin.Cash.handoverDebtPaid").replace("{amount}", azn(r.debt_paid ?? 0)) : "",
      (r.extra_amount ?? 0) > 0 ? t("Admin.Cash.handoverExtra").replace("{amount}", azn(r.extra_amount ?? 0)) : "",
    ].filter(Boolean).join(" ") : "";
    return { tone: r.status === "waiting_owner" || notes ? "warning" : "success", text: notes ? `${saved} ${notes}` : saved };
  });

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/cash", label: t("Admin.Cash.title") }}
        title={t("Admin.Cash.courierTitle")}
        subtitle={t("Admin.Cash.courierSubtitle")}
      />
      <div className="w-full min-w-0 max-w-md">
      <Field label={t("Admin.Cash.courierLabel")} hint={couriers.length === 0 ? t("Admin.Cash.emptyCouriers") : undefined}>
        <NativeSelect value={courier} onChange={(e) => { setCourier(e.target.value); setMessage(null); setReceipt(null); }}>
          <option value="">{t("Admin.Cash.chooseCourier")}</option>
          {couriers.map((c) => <option key={c.courier_id} value={c.courier_id}>{c.full_name}</option>)}
        </NativeSelect>
      </Field>
      </div>
      {!courier && held && (
        <section aria-labelledby="courier-held-title" className="space-y-2 md:max-w-xl">
          <h2 id="courier-held-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Cash.heldTitle")}</h2>
          {held.length === 0 ? <p className="text-sm text-muted-foreground">{t("Admin.Cash.heldNone")}</p> : (
            <MobileRows rows={held} getRowKey={(c) => c.courier_id} render={(c) => ({
              title: <button type="button" className="d-link text-left font-semibold" onClick={() => setCourier(c.courier_id)}>{c.full_name}</button>,
              amount: <Money value={c.total} />,
              meta: [t("Admin.Cash.heldOrders").replace("{n}", String(c.orders))],
            })} />
          )}
        </section>
      )}
      {courier && <CourierOrdersTable rows={orders} loading={loading} selection={selection} onChange={setSelection} />}
      {courier && lines.length > 0 && can("counter.manage") && (
        // Phones: with many orders the form is far below, so the picked count and cash stay in view until it.
        <div className="sticky bottom-[calc(var(--admin-bottom-nav-h,0px)+0.75rem)] z-20 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 shadow-lg md:hidden">
          <span className="text-sm font-medium text-ink">
            {t("Admin.Cash.selectedBar").replace("{n}", String(lines.length)).replace("{amount}", formatAzn(expected))}
          </span>
          <Button type="button" size="sm" variant="accent" onClick={() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>
            {t("Admin.Cash.goToHandover")}
          </Button>
        </div>
      )}
      {courier && orders.length > 0 && can("counter.manage") && (
        <section ref={formRef} className="d-rise space-y-4 rounded-2xl bg-muted p-4 md:max-w-xl md:p-6">
          <p className="flex flex-col gap-1 text-sm text-muted-foreground">
            {t("Admin.Cash.expectedCash")}
            <Money value={expected} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink" />
          </p>
          <Field label={t("Admin.Cash.cashReceived")} error={cents === null ? t("Admin.Cash.errAmount") : undefined}>
            <Input type="text" inputMode="decimal" autoComplete="off" value={cash} onChange={(e) => setCash(e.target.value)} className="tabular h-12 bg-background text-lg" />
          </Field>
          <Field label={t("Admin.Cash.handoverNote")}>
            <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button type="button" variant="accent" size="md" className="w-full rounded-[10px]" onClick={save} disabled={busy || !ready}>{t("Admin.Cash.saveHandover")}</Button>
        </section>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {message && receipt && (
        <a href={receipt} target="_blank" rel="noreferrer" className="d-link inline-flex min-h-11 items-center text-sm font-medium text-ink">{t("Admin.Cash.receiptLink")}</a>
      )}
    </div>
  );
}
