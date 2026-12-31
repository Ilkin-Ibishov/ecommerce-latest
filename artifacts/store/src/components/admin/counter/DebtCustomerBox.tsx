import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import {
  createTillCustomer, fetchStoreDebtCap, overCap, overLimit, searchTillCustomers, type StoreDebtCap, type TillCustomer,
} from "./till-customers";

// Who the debt is on (S6 AC 4-6): find a till customer by name or phone, or add one. The box only warns;
// the server decides whether a seller's debt sale is held for the owner.
export function DebtCustomerBox({ customer, onCustomerChange, debtAmount, overridesLimits, disabled }: {
  customer: TillCustomer | null;
  onCustomerChange: (c: TillCustomer | null) => void;
  debtAmount: number;
  overridesLimits: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<TillCustomer[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  // undefined while the cap is read, null when it could not be read (#918: the till then says so).
  const [cap, setCap] = useState<StoreDebtCap | null | undefined>(undefined);

  // Rules §5: the store cap warns too (a seller's sale is held; the owner only sees the warning).
  useEffect(() => {
    if (!customer) return;
    let live = true;
    setCap(undefined);
    // A read that fails clears the cap, so an old store's cap is never shown for this customer (#910 review).
    fetchStoreDebtCap().then((c) => live && setCap(c)).catch(() => live && setCap(null));
    return () => {
      live = false;
    };
  }, [customer]);

  useEffect(() => {
    if (customer || q.trim().length < 2) {
      setFound([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      searchTillCustomers(q.trim()).then((items) => live && setFound(items)).catch(() => live && setFound([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, customer]);

  const add = async () => {
    setError(null);
    const out = await createTillCustomer(name.trim(), phone.trim());
    if ("error" in out) {
      setError(t(out.error === "customer_phone_taken" ? "Admin.Counter.customerPhoneTaken" : "Admin.Counter.customerInvalid"));
      return;
    }
    setAdding(false);
    setName("");
    setPhone("");
    onCustomerChange(out);
  };

  if (customer) {
    const warn = !overridesLimits && (overLimit(customer, debtAmount) || customer.overdue);
    const capWarn = customer.effective_limit > 0 && overCap(cap ?? null, debtAmount);
    const capUnknown = customer.effective_limit > 0 && debtAmount > 0 && cap === null;
    return (
      <div className="d-fade space-y-1 rounded-[12px] bg-background p-3 text-sm">
        <p className="flex items-center justify-between gap-2">
          <span className="font-semibold text-ink">{customer.name} · {customer.phone}</span>
          <button type="button" disabled={disabled} onClick={() => onCustomerChange(null)} className="min-h-9 px-1 text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-ink">
            {t("Admin.Counter.customerChange")}
          </button>
        </p>
        <p className="text-muted-foreground">
          {t("Admin.Counter.customerDebtLine").replace("{balance}", customer.balance.toFixed(2)).replace("{limit}", customer.effective_limit.toFixed(2))}
        </p>
        {customer.effective_limit === 0 && <p className="text-destructive">{t("Admin.Counter.debtTurnedOff")}</p>}
        {warn && customer.effective_limit > 0 && <p className="text-warning">{t(customer.overdue ? "Admin.Counter.debtOverdueWarn" : "Admin.Counter.debtLimitWarn")}</p>}
        {capWarn && <p className="text-warning">{t(overridesLimits ? "Admin.Counter.debtCapOwnerWarn" : "Admin.Counter.debtCapWarn")}</p>}
        {capUnknown && <p className="text-muted-foreground">{t(overridesLimits ? "Admin.Counter.debtCapUnknownOwner" : "Admin.Counter.debtCapUnknown")}</p>}
      </div>
    );
  }

  return (
    <fieldset className="space-y-3 rounded-[12px] bg-background p-3 text-sm" disabled={disabled}>
      <legend className="float-left mb-1 w-full text-sm font-semibold text-ink">{t("Admin.Counter.debtCustomerTitle")}</legend>
      {!adding ? (
        <>
          <Field label={t("Admin.Counter.customerSearch")}>
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          </Field>
          {found.length > 0 && (
            <ul className="max-h-48 divide-y divide-border overflow-auto rounded-[10px] border border-border">
              {found.map((c) => (
                <li key={c.customer_id}>
                  <button type="button" onClick={() => onCustomerChange(c)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-ink transition-colors hover:bg-muted">
                    <span>{c.name} · {c.phone}</span>
                    <span className="tabular-nums text-muted-foreground">{c.balance.toFixed(2)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>{t("Admin.Counter.customerAdd")}</Button>
        </>
      ) : (
        <>
          <Field label={t("Admin.Counter.customerName")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={120} />
          </Field>
          <Field label={t("Admin.Counter.customerPhone")} error={error ?? undefined}>
            <Input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
          </Field>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={!name.trim() || !phone.trim()} onClick={() => void add()}>{t("Admin.Counter.customerSave")}</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setAdding(false)}>{t("Admin.Counter.cancel")}</Button>
          </div>
        </>
      )}
    </fieldset>
  );
}
