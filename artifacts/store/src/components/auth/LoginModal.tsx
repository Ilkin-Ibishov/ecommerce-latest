import { useCallback, useEffect, useRef, useState } from "react";
import { X, ArrowRight, RotateCcw, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import { formatPhone, isValidPhone, passwordSignIn, requestCodeDetailed, startSession, verifyCode, type SignInResult } from "./login-flow";
import { NewPasswordFields } from "./NewPasswordFields";
import { OtpBoxes } from "./OtpBoxes";

import { dButtonVariants } from "@/components/ui/button";
interface LoginModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  /**
   * Staff and owner sign-in (admin): a password is required, and the code screen always sets a new one.
   * Off (storefront): a customer may sign in with a password or with a WhatsApp code alone.
   */
  requirePassword?: boolean;
}

type Step = "phone" | "otp" | "name" | "success";

/**
 * Sign-in window (design note password-sign-in.md). The first screen takes the phone and the password. "Forgot your
 * password or first time here?" sends a WhatsApp code; the code screen then sets the new password in the same step.
 */
export function LoginModal({ open, onClose, onSuccess, requirePassword = false }: LoginModalProps) {
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [resetMode, setResetMode] = useState(false);
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const cooldownRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const { sessionId } = useCart();
  const { t } = useI18n();

  const clearTimers = useCallback(() => {
    if (cooldownRef.current !== null) {
      window.clearInterval(cooldownRef.current);
      cooldownRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const showError = (key: MessageKey, minutes?: number, phoneText?: string) => {
    const base = t(key).replace("{minutes}", String(minutes ?? ""));
    setError(phoneText ? `${base} ${phoneText}` : base);
  };

  const startCooldown = (seconds = 60) => {
    if (cooldownRef.current !== null) window.clearInterval(cooldownRef.current);
    setCooldown(Math.max(1, Math.min(60, Math.ceil(seconds))));
    cooldownRef.current = window.setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (cooldownRef.current !== null) {
            window.clearInterval(cooldownRef.current);
            cooldownRef.current = null;
          }
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  };

  const run = async (work: () => Promise<void>) => {
    setError("");
    setLoading(true);
    try { await work(); } catch { showError("StoreBuy.states.networkError"); } finally { setLoading(false); }
  };

  const finish = async (result: SignInResult) => {
    if (!result.ok) {
      showError(result.key, result.minutes);
      if (result.restart) setStep("phone");
      return;
    }
    await startSession(result, sessionId);
    if (result.isNew) {
      setStep("name");
    } else {
      setStep("success");
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => { onSuccess?.(); handleClose(); }, 1500);
    }
  };

  const sendCode = (reset: boolean) => run(async () => {
    const formatted = formatPhone(phone);
    if (!isValidPhone(formatted)) { showError("PasswordLogin.invalidPhone"); return; }
    const result = await requestCodeDetailed(formatted);
    if (!result.ok) {
      if (result.reason === "cooldown") {
        setResetMode(reset);
        setStep("otp");
        startCooldown(result.retryAfter ?? 60);
      }
      showError(result.key, undefined, result.shopPhone);
      return;
    }
    setResetMode(reset);
    setStep("otp");
    startCooldown(60);
  });

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      if (requirePassword) { showError("PasswordLogin.wrongCredentials"); return; }
      await sendCode(false);
      return;
    }
    await run(async () => {
      const formatted = formatPhone(phone);
      if (!isValidPhone(formatted)) { showError("PasswordLogin.invalidPhone"); return; }
      await finish(await passwordSignIn(formatted, password));
    });
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 6) { showError("PasswordLogin.codeInvalid"); return; }
    const needPassword = requirePassword || resetMode;
    if (needPassword && !newPassword) { showError("PasswordLogin.tooShort"); return; }
    if (newPassword && newPassword !== confirm) { showError("PasswordLogin.mismatch"); return; }
    await run(async () => finish(await verifyCode(formatPhone(phone), otp, newPassword || undefined)));
  };

  const handleNameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    setLoading(true);
    try {
      await userFetch(apiUrl("/profile"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName.trim() }),
      });
      setStep("success");
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => { onSuccess?.(); handleClose(); }, 1200);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = useCallback(() => {
    clearTimers();
    setCooldown(0);
    setStep("phone"); setPhone(""); setPassword(""); setOtp(""); setNewPassword(""); setConfirm("");
    setResetMode(false); setFullName(""); setError("");
    onClose();
  }, [clearTimers, onClose]);

  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      opener?.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  const inputClass =
    "h-[52px] w-full rounded-[10px] border border-input bg-background px-4 text-base text-ink placeholder:text-subtle transition-colors duration-[120ms] " +
    "focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30";
  const submitClass =
    dButtonVariants({ size: "xl", className: "w-full" });
  const linkClass =
    "min-h-11 w-full rounded-[10px] text-center text-sm text-muted-foreground transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const spinner = <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground motion-reduce:animate-none" />;
  const titleClass = "text-[22px] font-bold tracking-tight text-ink";
  const leadClass = "mt-1.5 text-[15px] leading-relaxed text-muted-foreground";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="d-fade absolute inset-0 bg-ink/55" onClick={handleClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-modal-title"
        className="d-rise relative max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-background px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 shadow-xl sm:max-w-[420px] sm:rounded-2xl sm:p-7"
      >
        <span aria-hidden="true" className="mx-auto -mt-2 mb-4 block h-1 w-10 rounded-full bg-border sm:hidden" />
        <button
          type="button"
          onClick={handleClose}
          aria-label={t("Aria.close")}
          className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={20} aria-hidden="true" />
        </button>

        {step === "phone" && (
          <div key="phone" className="d-fade">
            <h2 id="login-modal-title" className={cn(titleClass, "pr-10")}>{t("LoginModal.signInWithWhatsApp")}</h2>
            <p className={leadClass}>{t("LoginModal.phoneDescription")}</p>
            <form onSubmit={handlePhoneSubmit} className="mt-6 flex flex-col gap-3">
              <label htmlFor="login-phone" className="text-sm font-semibold text-ink">{t("StoreBuy.login.phoneLabel")}</label>
              <input id="login-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                placeholder="+994 XX XXX XX XX" autoComplete="tel" className={inputClass} autoFocus />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password" maxLength={128} required={requirePassword}
                placeholder={t("PasswordLogin.passwordPlaceholder")} aria-label={t("PasswordLogin.passwordPlaceholder")}
                className={inputClass} />
              {!requirePassword && <p className="text-[13px] leading-relaxed text-muted-foreground">{t("PasswordLogin.optionalHint")}</p>}
              {error && <p role="alert" className="d-fade text-sm font-medium text-destructive">{error}</p>}
              <button type="submit" disabled={loading} className={cn(submitClass, "mt-1")}>
                {loading && spinner}
                {loading ? t("PasswordLogin.signingIn") : t(password || requirePassword ? "PasswordLogin.signIn" : "LoginModal.sendCode")}
                {!loading && <ArrowRight size={18} aria-hidden="true" />}
              </button>
              <button type="button" data-testid="login-get-code" disabled={loading}
                onClick={() => { void sendCode(true); }} className={cn(linkClass, "font-medium text-ink underline decoration-input underline-offset-4 hover:decoration-ink")}>
                {t("PasswordLogin.getCode")}
              </button>
            </form>
          </div>
        )}

        {step === "otp" && (
          <div key="otp" className="d-fade">
            <h2 id="login-modal-title" className={cn(titleClass, "pr-10")}>{t("LoginModal.enterVerificationCode")}</h2>
            <p className={leadClass}>
              {t("LoginModal.codeSentTo").replace("{phone}", phone)}{" "}
              <button type="button" onClick={() => setStep("phone")}
                className="font-semibold text-ink underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
                {t("LoginModal.changePhone")}
              </button>
            </p>
            <form onSubmit={handleOtpSubmit} className="mt-6 flex flex-col gap-4">
              <OtpBoxes value={otp} onChange={setOtp} label={t("LoginModal.enterVerificationCode")} />
              <NewPasswordFields value={newPassword} confirm={confirm} onChange={setNewPassword}
                onConfirmChange={setConfirm} required={requirePassword || resetMode} />
              {error && <p role="alert" className="d-fade text-sm font-medium text-destructive">{error}</p>}
              <button type="submit" disabled={loading || otp.length !== 6} className={submitClass}>
                {loading && spinner}
                {loading ? t("LoginModal.verifying") : t("LoginModal.verifyCode")}
              </button>
              <div className="flex min-h-11 items-center justify-center">
                {cooldown > 0 ? (
                  <p className="tabular text-sm text-muted-foreground" aria-live="polite">{t("LoginModal.resendIn").replace("{seconds}", String(cooldown))}</p>
                ) : (
                  <button type="button" onClick={() => { void sendCode(resetMode); }}
                    className="flex min-h-11 items-center gap-1.5 rounded-[10px] px-3 text-sm font-medium text-ink transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <RotateCcw size={14} aria-hidden="true" /> {t("LoginModal.resendCode")}
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {step === "name" && (
          <div key="name" className="d-fade">
            <h2 id="login-modal-title" className={cn(titleClass, "pr-10")}>{t("LoginModal.welcome")}</h2>
            <p className={leadClass}>{t("LoginModal.namePrompt")}</p>
            <form onSubmit={handleNameSubmit} className="mt-6 flex flex-col gap-3">
              <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name"
                placeholder={t("LoginModal.namePlaceholder")} aria-label={t("LoginModal.namePlaceholder")} className={inputClass} autoFocus />
              <button type="submit" disabled={loading} className={submitClass}>
                {loading && spinner}
                {loading ? t("LoginModal.saving") : t("LoginModal.continue")}
              </button>
              <button type="button" onClick={() => {
                setStep("success");
                if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
                closeTimerRef.current = window.setTimeout(handleClose, 1200);
              }} className={linkClass}>
                {t("LoginModal.skip")}
              </button>
            </form>
          </div>
        )}

        {step === "success" && (
          <div key="success" className="d-fade flex flex-col items-center py-6 text-center" role="status">
            <span className="d-pop flex size-16 items-center justify-center rounded-full bg-success/15 text-success" aria-hidden="true">
              <Check size={30} strokeWidth={2.5} />
            </span>
            <h2 id="login-modal-title" className={cn(titleClass, "mt-4")}>{t("LoginModal.successTitle")}</h2>
            <p className={leadClass}>{t("LoginModal.successMessage")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
