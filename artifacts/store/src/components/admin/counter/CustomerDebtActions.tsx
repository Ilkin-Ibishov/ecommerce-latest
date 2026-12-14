import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { apiUrl } from "@/lib/api";
import { adminJson, AdminApiError } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { LEG_LABEL_KEYS } from "./SplitPaymentEditor";
import { toCents } from "./payments";
import type { TillCustomer } from "./till-customers";

const DEBT_ERRORS: Record<string, string> = {
  ST086: "Admin.Counter.invalidDebtAmount",
  ST089: "Admin.Counter.notAllowed",
  ST090: "Admin.Counter.writeOffReasonRequired",
};

// What can be done on a customer's debt (S6 AC 15-18): anyone at the till takes a repayment; the owner
// writes debt off with a reason and sets the customer's own limit (empty = the store default).
export function CustomerDebtActions({ customer, isOwner, onDone }: {
  customer: TillCustomer;
  isOwner: boolean;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [amount, setAmountRaw] = useState("");
  const [method, setMethodRaw] = useState<"cash" | "card" | "card_to_card">("cash");
  // S7 (issue #336): a resent repayment keeps its key, so a lost answer never records it twice. A changed
  // amount or method is a new repayment and gets a new key.
  const [repayKey, setRepayKey] = useState(() => crypto.randomUUID());
  const setAmount = (v: string) => { setAmountRaw(v); setRepayKey(crypto.randomUUID()); };
  const setMethod = (v: "cash" | "card" | "card_to_card") => { setMethodRaw(v); setRepayKey(crypto.randomUUID()); };
  const [offAmount, setOffAmount] = useState("");
  const [reason, setReason] = useState("");
  const [limit, setLimit] = useState(customer.own_limit === null ? "" : String(customer.own_limit));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const send = async (path: string, method_: "POST" | "PATCH", body: object, after: () => void) => {
    setBusy(true);
    setMessage(null);
    try {
      await adminJson(apiUrl(`/admin/counter/customers/${customer.customer_id}/${path}`), { method: method_, body: JSON.stringify(body) });
      after();
      setMessage(t("Admin.Counter.debtSaved"));
      onDone();
    } catch (e) {
      const key = e instanceof AdminApiError && e.code ? DEBT_ERRORS[e.code] : undefined;
      setMessage(key ? t(key) : t("Admin.Common.error"));
    } finally {
      setBusy(false);
    }
  };

  const cents = (v: string) => toCents(v) ?? 0;
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <fieldset className="space-y-2 rounded-lg border border-border p-3" disabled={busy || customer.balance <= 0}>
        <legend className="px-1 text-sm font-semibold">{t("Admin.Counter.repaymentTitle")}</legend>
        <Field label={t("Admin.Counter.amountAzn")}>
          <Input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label={t("Admin.Counter.paymentMethod")}>
          <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            {(["cash", "card", "card_to_card"] as const).map((m) => <option key={m} value={m}>{t(LEG_LABEL_KEYS[m])}</option>)}
          </NativeSelect>
        </Field>
        <Button type="button" disabled={cents(amount) <= 0}
          onClick={() => void send("repayments", "POST", { amount: cents(amount) / 100, method, client_key: repayKey }, () => setAmount(""))}>
          {t("Admin.Counter.repaymentSave")}
        </Button>
      </fieldset>
      {isOwner && (
        <fieldset className="space-y-2 rounded-lg border border-border p-3" disabled={busy || customer.balance <= 0}>
          <legend className="px-1 text-sm font-semibold">{t("Admin.Counter.writeOffTitle")}</legend>
          <Field label={t("Admin.Counter.amountAzn")}>
            <Input type="text" inputMode="decimal" value={offAmount} onChange={(e) => setOffAmount(e.target.value)} />
          </Field>
          <Field label={t("Admin.Counter.writeOffReason")}>
            <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button type="button" variant="destructive" disabled={cents(offAmount) <= 0 || !reason.trim()}
            onClick={() => void send("write-offs", "POST", { amount: cents(offAmount) / 100, reason: reason.trim() }, () => {
              setOffAmount("");
              setReason("");
            })}>
            {t("Admin.Counter.writeOffSave")}
          </Button>
        </fieldset>
      )}
      {isOwner && (
        <fieldset className="space-y-2 rounded-lg border border-border p-3" disabled={busy}>
          <legend className="px-1 text-sm font-semibold">{t("Admin.Counter.limitTitle")}</legend>
          <Field label={t("Admin.Counter.amountAzn")} hint={t("Admin.Counter.limitHint")}
            error={toCents(limit) === null ? t("Admin.Counter.splitBadAmount") : undefined}>
            <Input type="text" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
          </Field>
          <Button type="button" variant="outline" disabled={toCents(limit) === null}
            onClick={() => void send("limit", "PATCH", { debt_limit: limit.trim() === "" ? null : cents(limit) / 100 }, () => {})}>
            {t("Admin.Counter.limitSave")}
          </Button>
        </fieldset>
      )}
      {message && <p role="status" className="text-sm md:col-span-3">{message}</p>}
    </div>
  );
}
