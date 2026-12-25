import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/lib/i18n/context";
import { toCents } from "../counter/payments";
import { cashPost, newClientKey, type CashPerson } from "./cash-api";
import { ReservationPicker } from "./ReservationPicker";
import { useCashAction } from "./use-cash-action";

type Kind = "top_up" | "owner_take_out" | "deposit_refund";

// Cash put into or taken out of the box that is not a sale (S7 AC 9-12): each names a person and a reason.
// A resend keeps the same key so a lost answer never records the movement twice; any change makes a new key.
// Pul v2: on the Kassa page the form opens from a button in a sheet (`variant="dialog"`: no card or title, the sheet has them).
export function CashMovementForm({ people, onSaved, variant = "card" }: {
  people: CashPerson[]; onSaved: () => void; variant?: "card" | "dialog";
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<Kind>("top_up");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [person, setPerson] = useState("");
  const [reservation, setReservation] = useState("");
  const [key, setKey] = useState(newClientKey);
  const { busy, message, run } = useCashAction();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setKey(newClientKey()); };
  const cents = toCents(amount);
  const ready = cents !== null && cents > 0 && reason.trim() !== "" && person !== ""
    && (kind !== "deposit_refund" || reservation !== "");
  const save = () => run(() => cashPost("/admin/cash/movements", {
    kind, amount: (cents ?? 0) / 100, reason: reason.trim(), person_id: person, client_key: key,
    ...(kind === "deposit_refund" ? { reservation_id: reservation } : {}),
  }), () => {
    setAmount("");
    setReason("");
    setReservation("");
    setKey(newClientKey());
    onSaved();
    return { tone: "success", text: t("Admin.Cash.movementSaved") };
  });
  return (
    <section aria-label={variant === "dialog" ? t("Admin.Cash.movementTitle") : undefined}
      className={variant === "dialog" ? "space-y-4" : "space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6"}>
      {variant === "card" && <h2 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Cash.movementTitle")}</h2>}
      <SegmentedControl aria-label={t("Admin.Cash.kindLabel")} value={kind} onValueChange={edit(setKind)} disabled={busy}
        options={[
          { value: "top_up", label: t("Admin.Cash.kindTopUp") },
          { value: "owner_take_out", label: t("Admin.Cash.kindTakeOut") },
          { value: "deposit_refund", label: t("Admin.Cash.kindRefund") },
        ]} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("Admin.Cash.amountLabel")} error={cents === null ? t("Admin.Cash.errAmount") : undefined}>
          <Input type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => edit(setAmount)(e.target.value)} />
        </Field>
        <Field label={t("Admin.Cash.personLabel")}>
          <NativeSelect value={person} onChange={(e) => edit(setPerson)(e.target.value)}>
            <option value="">{t("Admin.Cash.choosePerson")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? p.id}</option>)}
          </NativeSelect>
        </Field>
      </div>
      {kind === "deposit_refund" && <ReservationPicker value={reservation} onChange={edit(setReservation)} />}
      <Field label={t("Admin.Cash.movementReason")}>
        <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => edit(setReason)(e.target.value)} />
      </Field>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="button" className="min-h-11 w-full rounded-[10px] sm:w-auto md:min-h-10" onClick={save} disabled={busy || !ready}>{t("Admin.Cash.saveMovement")}</Button>
    </section>
  );
}
