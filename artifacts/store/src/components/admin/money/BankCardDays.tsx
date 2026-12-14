import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { toCents } from "../counter/payments";
import { cashPost, newClientKey } from "../cash/cash-api";
import { useCashAction } from "../cash/use-cash-action";
import { CARD_SOURCES, type CardDay } from "./money-api";

// Card money by day (S8 AC 6): tick the days one bank payout covered and type what arrived. The difference from the
// days' card total is the commission. Each day shows what its card money is made of (till, courier, pickup,
// deposits, debt repaid). A received day shows as received; undo it from the payouts list.
export function BankCardDays({ days, onSaved }: { days: CardDay[]; onSaved: () => void }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<string[]>([]);
  const [received, setReceived] = useState("");
  const [key, setKey] = useState(newClientKey);
  const { busy, message, run } = useCashAction();
  const toggle = (day: string) => {
    setPicked((p) => (p.includes(day) ? p.filter((d) => d !== day) : [...p, day]));
    setKey(newClientKey());
  };
  const total = days.filter((d) => picked.includes(d.day)).reduce((s, d) => s + Math.round(d.remaining * 100), 0);
  const cents = toCents(received);
  const ready = picked.length > 0 && received.trim() !== "" && cents !== null && cents <= total;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(() => cashPost("/admin/bank/payouts", { days: picked, received_amount: (cents ?? 0) / 100, client_key: key }), () => {
      setPicked([]);
      setReceived("");
      setKey(newClientKey());
      onSaved();
      return { tone: "success", text: t("Admin.Money.payoutSaved") };
    });
  };
  if (days.length === 0) return <p className="text-sm text-muted-foreground">{t("Admin.Money.noCardDays")}</p>;
  return (
    <form onSubmit={save} aria-labelledby="card-days-caption" className="space-y-3">
      <div tabIndex={0} role="region" aria-labelledby="card-days-caption" className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption id="card-days-caption" className="pb-2 text-left font-semibold text-ink">{t("Admin.Money.cardDaysTitle")}</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1">{t("Admin.Money.dayLabel")}</th>
              <th scope="col" className="text-right">{t("Admin.Money.cardTotal")}</th>
              <th scope="col" className="text-right">{t("Admin.Money.estCommission")}</th>
              <th scope="col" className="pl-3">{t("Admin.Money.statusLabel")}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day} className="border-b border-border">
                <th scope="row" className="py-1 font-normal">
                  {d.paid ? formatDate(d.day) : (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="days" value={d.day} checked={picked.includes(d.day)} onChange={() => toggle(d.day)} />
                      {formatDate(d.day)}
                    </label>
                  )}
                </th>
                <td className="text-right">
                  <Money value={d.card_total} />
                  <span className="block text-xs text-muted-foreground">
                    {CARD_SOURCES.filter((k) => d.by_source?.[k]).map((k) => (
                      <span key={k} className="ml-2">{t(`Admin.Money.source_${k}`)} <Money value={d.by_source[k] ?? 0} /></span>
                    ))}
                  </span>
                </td>
                <td className="text-right">{d.paid ? "—" : <Money value={d.estimated_commission} />}</td>
                <td className="pl-3">
                  {t(d.paid ? "Admin.Money.dayReceived" : "Admin.Money.dayInTransit")}
                  {!d.paid && d.received_card > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {t("Admin.Money.dayStillToCome")} <Money value={d.remaining} />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picked.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm">{t("Admin.Money.pickedTotal")}: <Money value={total / 100} className="font-semibold" /></p>
          <Field label={t("Admin.Money.receivedLabel")} required
            error={cents === null || (cents ?? 0) > total ? t("Admin.Money.errReceived") : undefined}>
            <Input name="received_amount" type="text" inputMode="decimal" autoComplete="off" value={received}
              onChange={(e) => { setReceived(e.target.value); setKey(newClientKey()); }} />
          </Field>
        </div>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={busy || !ready}>{t("Admin.Money.savePayout")}</Button>
    </form>
  );
}
