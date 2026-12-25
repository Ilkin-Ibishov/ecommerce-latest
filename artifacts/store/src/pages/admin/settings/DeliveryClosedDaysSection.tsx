import { useCallback, useEffect, useId, useState } from "react";
import { addCalendarDays, bakuTodayIso } from "@workspace/common";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { formatDeliveryDay } from "@/lib/delivery-time";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";

interface ClosedDay {
  day: string;
  note: string | null;
}

/** Checkout offers days up to today + 30 (#508), so a day further ahead closes nothing a customer can pick yet. */
const FURTHEST_DAY = 90;

/**
 * #714: days the store takes no new pickup or delivery orders, such as 31 December. The day list at checkout and on the
 * phone-order form leaves them out, and "as soon as possible" moves past them. Orders already placed keep their day:
 * when some fall on a closed day, the owner is told how many so they can agree another day with those customers.
 */
export function DeliveryClosedDaysSection() {
  const { t, locale } = useI18n();
  const id = useId();
  const [days, setDays] = useState<ClosedDay[] | null>(null);
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [affected, setAffected] = useState<{ day: string; count: number } | null>(null);
  const { confirm, dialogProps } = useConfirm();
  const today = bakuTodayIso();

  const load = useCallback(async () => {
    try {
      const schedule = await adminJson<{ closed_days: ClosedDay[] }>(apiUrl("/admin/delivery-schedule"));
      if (!Array.isArray(schedule?.closed_days)) throw new Error("Unexpected delivery schedule answer");
      setDays(schedule.closed_days);
    } catch {
      setError(t("Admin.DeliveryClosedDays.loadFailed"));
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const call = async (path: string, init: RequestInit): Promise<{ affected_orders?: number } | null> => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(path), init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `Admin.DeliveryClosedDays.err_${String(body?.error ?? "")}`;
        setError(t(key) === key ? t("Admin.DeliveryClosedDays.saveFailed") : t(key));
        return null;
      }
      if (Array.isArray(body?.closed_days)) setDays(body.closed_days);
      return body;
    } catch {
      setError(t("Admin.Common.networkError"));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) {
      setError(t("Admin.DeliveryClosedDays.dayInvalid"));
      return;
    }
    const trimmed = note.trim();
    const answer = await call("/admin/delivery-schedule/closed-days", {
      method: "POST",
      body: JSON.stringify(trimmed ? { day, note: trimmed } : { day }),
    });
    if (!answer) return;
    setAffected(answer.affected_orders ? { day, count: answer.affected_orders } : null);
    setDay("");
    setNote("");
  };

  const reopen = (d: ClosedDay) => {
    confirm({
      title: t("Admin.DeliveryClosedDays.reopenTitle"),
      message: t("Admin.DeliveryClosedDays.reopenConfirm").replace("{day}", formatDeliveryDay(d.day, locale)),
      onConfirm: () => {
        if (affected?.day === d.day) setAffected(null);
        void call(`/admin/delivery-schedule/closed-days/${d.day}`, { method: "DELETE" });
      },
    });
  };

  return (
    <div className="space-y-4 border-t border-border pt-4" data-testid="delivery-closed-days">
      <div className="space-y-1">
        <h3 className="font-semibold text-sm">{t("Admin.DeliveryClosedDays.title")}</h3>
        <p className="text-xs text-muted-foreground">{t("Admin.DeliveryClosedDays.hint")}</p>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {affected && (
        <Notice tone="warning">
          {t("Admin.DeliveryClosedDays.affected")
            .replace("{count}", String(affected.count))
            .replace("{day}", formatDeliveryDay(affected.day, locale))}
        </Notice>
      )}
      <ul className="divide-y divide-border rounded-lg border border-border empty:hidden">
        {(days ?? []).map((d) => (
          <li key={d.day} className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <p className="min-w-0 flex-1">
              <span className="font-medium">{formatDeliveryDay(d.day, locale)}</span>
              {d.note && <span className="ml-2 text-xs text-muted-foreground">{d.note}</span>}
            </p>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => reopen(d)}>
              {t("Admin.DeliveryClosedDays.reopen")}
            </Button>
          </li>
        ))}
      </ul>
      {days !== null && days.length === 0 && <p className="text-xs text-muted-foreground">{t("Admin.DeliveryClosedDays.none")}</p>}
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Field id={`${id}-day`} label={t("Admin.DeliveryClosedDays.day")} className="w-44">
          <Input type="date" min={today} max={addCalendarDays(today, FURTHEST_DAY)} value={day}
            onChange={(e) => { setDay(e.target.value); setError(null); }} />
        </Field>
        <Field id={`${id}-note`} label={t("Admin.DeliveryClosedDays.note")} className="min-w-48 flex-1">
          <Input maxLength={100} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${id}-note-hint`} />
        </Field>
        <Button type="submit" variant="secondary" size="sm" disabled={busy || days === null || day === ""}>
          {t("Admin.DeliveryClosedDays.close")}
        </Button>
      </form>
      <p id={`${id}-note-hint`} className="-mt-2 text-xs text-muted-foreground">{t("Admin.DeliveryClosedDays.noteHint")}</p>
      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.DeliveryClosedDays.reopen")} />
    </div>
  );
}
