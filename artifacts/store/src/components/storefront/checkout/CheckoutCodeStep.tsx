import { useEffect, useState, type FormEvent } from "react";
import { RotateCcw } from "lucide-react";
import { passwordSignIn, verifyCode, type SignInResult } from "@/components/auth/login-flow";
import { OtpBoxes } from "@/components/auth/OtpBoxes";
import { dButtonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import { CODE_COOLDOWN_MS, type CheckoutCode } from "./useCheckoutCode";

interface CheckoutCodeStepProps {
  code: CheckoutCode;
  open: boolean;
  /** False while the page still loads what the order needs (the delivery methods). */
  ready: boolean;
  /** The shop's phone from its settings, "" when it has none. */
  shopPhone: string;
  onChangePhone: () => void;
  /** Signs the customer in and places the order; settles once the page has taken over. */
  onVerified: (result: Extract<SignInResult, { ok: true }>) => Promise<void>;
}

const LINK =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm font-medium text-ink transition-colors " +
  "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

/** Seconds left before the server sends another code. */
function useCooldown(sentAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  const left = sentAt ? Math.max(0, Math.ceil((sentAt + CODE_COOLDOWN_MS - now) / 1000)) : 0;
  useEffect(() => {
    setNow(Date.now());
    if (!sentAt || Date.now() >= sentAt + CODE_COOLDOWN_MS) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sentAt]);
  return Math.min(left, CODE_COOLDOWN_MS / 1000);
}

/**
 * Checkout for a customer who is not signed in (#588): the code sent to the number in the form confirms it and places
 * the order in one press. The screen is the same for a number with an account and one without: which of the two it was
 * is settled on the server after a right code. Someone who has a password may type that instead.
 */
export function CheckoutCodeStep({ code, open, ready, shopPhone, onChangePhone, onVerified }: CheckoutCodeStepProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"code" | "password">("code");
  const [digits, setDigits] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wait = useCooldown(code.sentAt);

  useEffect(() => {
    if (open) return;
    setMode("code"); setDigits(""); setPassword(""); setError("");
  }, [open]);

  const show = (key: MessageKey, minutes?: number) => setError(t(key).replace("{minutes}", String(minutes ?? "")));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    setError("");
    setBusy(true);
    try {
      const result = mode === "code" ? await verifyCode(code.phone, digits) : await passwordSignIn(code.phone, password);
      if (result.ok) {
        await onVerified(result);
        return;
      }
      if (result.restart) { code.spend(); setDigits(""); }
      if (result.key === "PasswordLogin.passwordRequired") {
        setMode("password");
        show("CheckoutCode.passwordNeeded");
        return;
      }
      show(result.key, result.minutes);
    } catch {
      show("StoreBuy.states.networkError");
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: "code" | "password") => { setMode(next); setError(""); };
  const lead = mode === "password"
    ? t("CheckoutCode.passwordLead").replace("{phone}", code.phone)
    : code.sentAt ? t("CheckoutCode.lead").replace("{phone}", code.phone) : code.sending ? t("LoginModal.sending") : code.phone;
  const fallbackPhone = code.problemPhone || shopPhone;
  const problemText = code.problem
    ? (code.problem === "PasswordLogin.rateLimit" && fallbackPhone ? `${t(code.problem)} ${fallbackPhone}` : t(code.problem))
    : "";
  const message = error || (mode === "code" ? problemText : "");
  const codeLate = mode === "code" && !code.sending && wait === 0;
  const [beforePhone, afterPhone = ""] = t("CheckoutCode.noCode").split("{phone}");

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) code.close(); }}>
      <DialogContent className="max-w-[420px]">
        <DialogTitle>{t("CheckoutCode.title")}</DialogTitle>
        <DialogDescription className="text-[15px] leading-relaxed" aria-live="polite">{lead}</DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {mode === "code" ? (
            <OtpBoxes value={digits} onChange={setDigits} label={t("LoginModal.enterVerificationCode")} />
          ) : (
            <Input size="touch" className="rounded-[10px]" type="password" autoComplete="current-password" maxLength={128}
              value={password} onChange={(e) => setPassword(e.target.value)} autoFocus
              placeholder={t("PasswordLogin.passwordPlaceholder")} aria-label={t("PasswordLogin.passwordPlaceholder")} />
          )}
          {message && <p role="alert" className="text-sm font-medium text-destructive">{message}</p>}
          <button
            type="submit"
            disabled={busy || !ready || (mode === "code" ? digits.length !== 6 : !password)}
            aria-busy={busy || undefined}
            className={dButtonVariants({ size: "xl", className: "w-full" })}
          >
            {busy ? t("Checkout.placingOrder") : t("CheckoutCode.submit")}
          </button>
        </form>
        <div className="flex flex-wrap items-center justify-center gap-x-2">
          {mode === "code" && !codeLate && !code.sending && (
            <span className="tabular px-3 text-sm text-muted-foreground">{t("LoginModal.resendIn").replace("{seconds}", String(wait))}</span>
          )}
          {codeLate && (
            <button type="button" className={LINK} disabled={busy} onClick={() => { setDigits(""); setError(""); code.resend(); }}>
              <RotateCcw size={14} aria-hidden="true" /> {t("LoginModal.resendCode")}
            </button>
          )}
          <button type="button" className={LINK} disabled={busy} onClick={onChangePhone}>{t("LoginModal.changePhone")}</button>
          <button type="button" className={LINK} disabled={busy} onClick={() => switchMode(mode === "code" ? "password" : "code")}>
            {t(mode === "code" ? "CheckoutCode.usePassword" : "CheckoutCode.useCode")}
          </button>
        </div>
        {codeLate && shopPhone && (
          <p className="text-center text-sm text-muted-foreground">
            {beforePhone}
            <a href={`tel:${shopPhone.replace(/[^\d+]/g, "")}`} className="tabular font-semibold text-ink underline underline-offset-4">{shopPhone}</a>
            {afterPhone}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
