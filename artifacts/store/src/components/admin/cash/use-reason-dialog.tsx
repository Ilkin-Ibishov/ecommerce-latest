import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { toCents } from "../counter/payments";

interface AskOptions {
  title: string;
  message: string;
  destructive?: boolean;
  /** Asks for an amount too, as for a courier debt write-off; the confirm stays off until it is valid. */
  amountLabel?: string;
  /** The text is an optional note, as for the owner's approval of a close; the confirm does not wait for it. */
  optionalNote?: boolean;
  onConfirm: (reason: string, amount: number) => void;
}

// The owner's acts that need a written reason (reverse a movement, reopen a hand-over, write off courier debt):
// one confirm dialog with the reason, and an amount where the act takes one. An approval takes an optional note.
export function useReasonDialog(): { ask: (opts: AskOptions) => void; dialog: ReactNode } {
  const { t } = useI18n();
  const [opts, setOpts] = useState<AskOptions | null>(null);
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const cents = toCents(amount);
  const amountOk = !opts?.amountLabel || (cents !== null && cents > 0);
  const textOk = opts?.optionalNote || reason.trim() !== "";
  const close = () => setOpts(null);
  const dialog = (
    <ConfirmDialog open={opts !== null} title={opts?.title ?? ""} message={opts?.message ?? ""}
      destructive={opts?.destructive} confirmDisabled={!textOk || !amountOk} onCancel={close}
      onConfirm={() => {
        if (opts && textOk && amountOk) opts.onConfirm(reason.trim(), (cents ?? 0) / 100);
        close();
      }}>
      <div className="space-y-3">
        {opts?.amountLabel && (
          <Field label={opts.amountLabel}>
            <Input type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
        <Field label={t(opts?.optionalNote ? "Admin.Cash.notePrompt" : "Admin.Cash.reasonPrompt")}>
          <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </ConfirmDialog>
  );
  return {
    ask: (o) => { setReason(""); setAmount(""); setOpts(o); },
    dialog,
  };
}
