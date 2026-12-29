import type { ReactNode } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Spinner } from "@/components/ui/spinner";
import { dButtonVariants } from "@/components/ui/button";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { formatAzn } from "@/lib/format-money";
import { cn } from "@/lib/utils";
import { whatsappLink } from "@/components/admin/cash/cash-api";
import { debtDays, isOverLimit } from "@/components/admin/counter/till-customers";
import {
  courierShortfalls, courierTerminalBreakdown, isCourierOverLimit, useReceivable,
} from "@/components/admin/money/receivable-data";

const action = cn(dButtonVariants({ variant: "outline" }), "shrink-0 bg-background");

function Row({ title, meta, amount, tone, children }: {
  title: ReactNode; meta?: ReactNode; amount?: number; tone?: "danger"; children?: ReactNode;
}) {
  return (
    <li className="flex min-h-14 items-center gap-3 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{title}</span>
        {meta && <span className={cn("block text-[13px] leading-snug", tone === "danger" ? "text-destructive-text" : "text-muted-foreground")}>{meta}</span>}
      </span>
      {amount !== undefined && <Money value={amount} className="font-semibold text-ink" />}
      {children}
    </li>
  );
}

function Group({ id, title, total, children, footer }: { id: string; title: string; total?: number; children: ReactNode; footer?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <h2 id={id} className="flex items-baseline justify-between gap-3 text-base font-semibold tracking-[-0.01em] text-ink">
        <span>{title}</span>{total !== undefined && <Money value={total} />}
      </h2>
      <ul className="mt-2 divide-y divide-border">{children}</ul>
      {footer && <div className="mt-3 space-y-1 text-[13px] text-muted-foreground">{footer}</div>}
    </section>
  );
}

// "Alınacaq pul" (Pul v2, docs/design-notes/pul-v2.md, canvas P3): the money that is the shop's but not in hand yet.
// Couriers first (each with the step that brings the money in), then customers, oldest debt first. "Xatırlat" only
// opens WhatsApp on the owner's phone with a ready text; the owner sends it.
export default function ReceivablePage() {
  const { t } = useI18n();
  const { can } = useAdminRole();
  const seesMoney = can("money.view");
  const { data, loading } = useReceivable(seesMoney);
  const held = data.held?.items ?? [];
  const shortfalls = courierShortfalls(data.couriers);
  const courierById = new Map((data.couriers ?? []).map((c) => [c.courier_id, c]));
  const terminalByCourier = courierTerminalBreakdown(data.waitingHandovers);
  const heldIds = new Set(held.map((c) => c.courier_id));
  const waitingOnlyWithCard = Array.from(terminalByCourier.entries()).filter(([id, b]) => !heldIds.has(id) && b.card > 0);
  const overShortfalls = shortfalls.filter((c) => isCourierOverLimit(c.balance, data.courierDebtLimit));
  const debtors = (data.debts?.items ?? []).filter((c) => c.balance > 0);
  const heldTotal = held.reduce((s, c) => s + Math.round(c.total * 100), 0) / 100;
  const debtTotal = data.debts?.open_debt ?? 0;
  const total = heldTotal + debtTotal;
  const handover = (id: string) => `/admin/cash/courier?courier=${id}`;
  const hasCouriersSection = held.length > 0 || shortfalls.length > 0 || waitingOnlyWithCard.length > 0;
  const nothing = !loading && !hasCouriersSection && debtors.length === 0
    && (seesMoney || (data.couriers ?? []).length === 0);

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/money", label: t("Admin.Money.title") }}
        title={t("Admin.MoneyV2.recvTitle")}
        subtitle={seesMoney && !loading ? `${t("Admin.MoneyV2.recvSubtitle")} ${formatAzn(total)}` : t("Admin.MoneyV2.recvSubtitle")}
      />
      {loading && <Spinner />}
      {nothing && <p className="text-sm text-muted-foreground">{t("Admin.MoneyV2.recvNothing")}</p>}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {seesMoney && hasCouriersSection && (
          <Group id="recv-couriers" title={t("Admin.MoneyV2.recvCouriers")} total={heldTotal}
            footer={data.held && !data.held.complete ? t("Admin.Money.whereCouriersPartial") : undefined}>
            {held.map((c) => {
              const over = isCourierOverLimit(courierById.get(c.courier_id)?.balance, data.courierDebtLimit);
              const split = terminalByCourier.get(c.courier_id);
              const baseMeta = t("Admin.MoneyV2.recvCourierMeta").replace("{n}", String(c.orders)).replace("{d}", String(debtDays(c.oldest) ?? 0));
              const meta = split && split.card > 0
                ? `${baseMeta} · ${t("Admin.MoneyV2.recvCashCardSplit").replace("{cash}", formatAzn(c.total)).replace("{card}", formatAzn(split.card))}`
                : baseMeta;
              return (
                <Row key={c.courier_id} amount={c.total} meta={meta} tone={over ? "danger" : undefined}
                  title={over ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span>{c.full_name}</span>
                      <Badge variant="warning">{t("Admin.MoneyV2.recvCourierOverLimit").replace("{limit}", formatAzn(data.courierDebtLimit))}</Badge>
                    </span>
                  ) : c.full_name}>
                  <Link href={handover(c.courier_id)} className={action}>{t("Admin.MoneyV2.recvHandover")}</Link>
                </Row>
              );
            })}
            {waitingOnlyWithCard.map(([courierId, split]) => {
              const name = courierById.get(courierId)?.full_name
                ?? data.waitingHandovers?.find((h) => h.courier?.id === courierId)?.courier?.full_name
                ?? "—";
              const over = isCourierOverLimit(courierById.get(courierId)?.balance, data.courierDebtLimit);
              return (
                <Row key={`waiting-${courierId}`} amount={split.cash} tone={over ? "danger" : undefined}
                  title={over ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span>{name}</span>
                      <Badge variant="warning">{t("Admin.MoneyV2.recvCourierOverLimit").replace("{limit}", formatAzn(data.courierDebtLimit))}</Badge>
                    </span>
                  ) : name}
                  meta={t("Admin.MoneyV2.recvCashCardSplit").replace("{cash}", formatAzn(split.cash)).replace("{card}", formatAzn(split.card))}>
                  <Link href={handover(courierId)} className={action}>{t("Admin.MoneyV2.recvHandover")}</Link>
                </Row>
              );
            })}
            {shortfalls.length > 0 && (
              <Row tone={overShortfalls.length > 0 ? "danger" : undefined}
                title={overShortfalls.length > 0 ? (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{t("Admin.MoneyV2.recvShortage")}</span>
                    <Badge variant="warning">{t("Admin.MoneyV2.recvCourierOverLimit").replace("{limit}", formatAzn(data.courierDebtLimit))}</Badge>
                  </span>
                ) : t("Admin.MoneyV2.recvShortage")}
                meta={`${t("Admin.MoneyV2.recvShortageMeta").replace("{n}", String(shortfalls.length))} · ${shortfalls.map((c) =>
                  isCourierOverLimit(c.balance, data.courierDebtLimit) ? `${c.full_name} (${formatAzn(c.balance)})` : c.full_name
                ).join(", ")}`}
                amount={shortfalls.reduce((s, c) => s + Math.round(Number(c.balance) * 100), 0) / 100}>
                <Link href={handover(shortfalls[0].courier_id)} className={action}>{t("Admin.MoneyV2.recvHandover")}</Link>
              </Row>
            )}
          </Group>
        )}
        {!seesMoney && (data.couriers ?? []).length > 0 && (
          <Group id="recv-couriers" title={t("Admin.MoneyV2.recvCouriers")} footer={t("Admin.MoneyV2.recvCourierNames")}>
            {(data.couriers ?? []).map((c) => (
              <Row key={c.courier_id} title={c.full_name}>
                <Link href={handover(c.courier_id)} className={action}>{t("Admin.MoneyV2.recvHandover")}</Link>
              </Row>
            ))}
          </Group>
        )}
        {debtors.length > 0 && (
          <Group id="recv-customers" title={t("Admin.MoneyV2.recvCustomers")} total={debtTotal} footer={<>
            <p>{t("Admin.MoneyV2.recvCustomersHint")}</p>
            {data.debts?.cap_enabled && data.debts.cap_amount > 0 && (
              <p>{t("Admin.MoneyV2.recvCap").replace("{open}", formatAzn(debtTotal)).replace("{cap}", formatAzn(data.debts.cap_amount))}</p>
            )}
            <Link href="/admin/counter/debts" className="d-link font-medium text-ink">{t("Admin.MoneyV2.recvAllDebts")}</Link>
          </>}>
            {debtors.map((c) => {
              const over = isOverLimit(c);
              const days = t("Admin.MoneyV2.recvCustomerMeta").replace("{d}", String(debtDays(c.owed_since) ?? 0));
              const wa = whatsappLink(c.phone, t("Admin.MoneyV2.recvRemindText").replace("{name}", c.name).replace("{amount}", formatAzn(c.balance)));
              return (
                <Row key={c.customer_id} amount={c.balance} tone={over ? "danger" : undefined}
                  title={<Link href={`/admin/counter/customers/${c.customer_id}`} className="d-link">{c.name}</Link>}
                  meta={over ? `${days} · ${t("Admin.MoneyV2.recvOverLimit").replace("{limit}", formatAzn(c.effective_limit))}` : days}>
                  {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={action}>{t("Admin.MoneyV2.recvRemind")}</a>}
                </Row>
              );
            })}
          </Group>
        )}
      </div>
    </div>
  );
}
