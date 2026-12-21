import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { cashPost } from "../cash/cash-api";
import { useCashAction } from "../cash/use-cash-action";
import { useAdminRole } from "@/lib/hooks/useAdminRole";

// Undo a money record with a reason (S8: expenses, payouts, bank movements). A holder of money.out (#541: every
// reverse route it calls needs that key) types why, then confirms.
export function ReverseButton({ path, label, onDone }: { path: string; label: string; onDone: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, message, run } = useCashAction();
  const { can } = useAdminRole();
  if (!can("money.out")) return null;
  if (!open) {
    return <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>{label}</Button>;
  }
  const confirm = () => run(() => cashPost(path, { reason: reason.trim() }), () => { setOpen(false); onDone(); return null; });
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Input aria-label={t("Admin.Money.reverseReason")} placeholder={t("Admin.Money.reverseReason")} maxLength={500}
        value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 w-40" />
      <Button type="button" size="sm" disabled={busy || reason.trim() === ""} onClick={() => void confirm()}>{t("Admin.Money.confirmReverse")}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>{t("Admin.Common.cancel")}</Button>
      {message && <span role="alert" className="text-destructive">{message.text}</span>}
    </span>
  );
}
