import { useState } from "react";
import { X, Phone, ArrowRight, RotateCcw } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import { formatPhone, isValidPhone, passwordSignIn, requestCode, startSession, verifyCode, type SignInResult } from "./login-flow";
import { NewPasswordFields } from "./NewPasswordFields";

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
  const { sessionId } = useCart();
  const { t } = useI18n();

  const showError = (key: MessageKey, minutes?: number) =>
    setError(t(key).replace("{minutes}", String(minutes ?? "")));

  const startCooldown = () => {
    setCooldown(60);
    const interval = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) { clearInterval(interval); return 0; }
        return c - 1;
      });
    }, 1000);
  };

  const run = async (work: () => Promise<void>) => {
    setError("");
    setLoading(true);
    try { await work(); } catch { showError("PasswordLogin.networkError"); } finally { setLoading(false); }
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
      setTimeout(() => { onSuccess?.(); handleClose(); }, 1500);
    }
  };

  const sendCode = (reset: boolean) => run(async () => {
    const formatted = formatPhone(phone);
    if (!isValidPhone(formatted)) { showError("PasswordLogin.invalidPhone"); return; }
    const problem = await requestCode(formatted);
    if (problem) { showError(problem); return; }
    setResetMode(reset);
    setStep("otp");
    startCooldown();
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
      setTimeout(() => { onSuccess?.(); handleClose(); }, 1200);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setStep("phone"); setPhone(""); setPassword(""); setOtp(""); setNewPassword(""); setConfirm("");
    setResetMode(false); setFullName(""); setError("");
    onClose();
  };

  if (!open) return null;

  const inputClass = "w-full px-4 py-3 rounded-xl border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring text-sm";
  const submitClass = "w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground py-3 rounded-xl font-medium hover:bg-primary/90 transition disabled:opacity-50";
  const linkClass = "text-xs text-muted-foreground hover:text-foreground w-full text-center";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={handleClose} />
      <div className="relative bg-background rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6 border border-border">
        <button onClick={handleClose} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-accent transition">
          <X size={18} />
        </button>

        {step === "phone" && (
          <div>
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 mb-4">
              <Phone size={22} className="text-brand" />
            </div>
            <h2 className="text-xl font-bold mb-1">{t("LoginModal.signInWithWhatsApp")}</h2>
            <p className="text-sm text-muted-foreground mb-6">{t("LoginModal.phoneDescription")}</p>
            <form onSubmit={handlePhoneSubmit} className="space-y-4">
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                placeholder="+994 XX XXX XX XX" autoComplete="tel" className={inputClass} autoFocus />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password" maxLength={128} required={requirePassword}
                placeholder={t("PasswordLogin.passwordPlaceholder")} aria-label={t("PasswordLogin.passwordPlaceholder")}
                className={inputClass} />
              {!requirePassword && <p className="text-xs text-muted-foreground">{t("PasswordLogin.optionalHint")}</p>}
              {error && <p className="text-sm text-destructive">{error}</p>}
              <button type="submit" disabled={loading} className={submitClass}>
                {loading ? t("PasswordLogin.signingIn") : t(password || requirePassword ? "PasswordLogin.signIn" : "LoginModal.sendCode")}
                {!loading && <ArrowRight size={16} />}
              </button>
              <button type="button" data-testid="login-get-code" disabled={loading}
                onClick={() => { void sendCode(true); }} className="text-xs text-brand hover:underline w-full text-center">
                {t("PasswordLogin.getCode")}
              </button>
            </form>
          </div>
        )}

        {step === "otp" && (
          <div>
            <h2 className="text-xl font-bold mb-1">{t("LoginModal.enterVerificationCode")}</h2>
            <p className="text-sm text-muted-foreground mb-6">
              {t("LoginModal.codeSentTo").replace("{phone}", phone)}
            </p>
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"
                value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="------"
                className="w-full px-4 py-3 rounded-xl border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring text-center text-2xl tracking-widest font-mono"
                autoFocus />
              <NewPasswordFields value={newPassword} confirm={confirm} onChange={setNewPassword}
                onConfirmChange={setConfirm} required={requirePassword || resetMode} />
              {error && <p className="text-sm text-destructive">{error}</p>}
              <button type="submit" disabled={loading || otp.length !== 6} className={submitClass}>
                {loading ? t("LoginModal.verifying") : t("LoginModal.verifyCode")}
              </button>
              <div className="text-center">
                {cooldown > 0 ? (
                  <p className="text-xs text-muted-foreground">{t("LoginModal.resendIn").replace("{seconds}", String(cooldown))}</p>
                ) : (
                  <button type="button" onClick={() => { void sendCode(resetMode); }}
                    className="text-xs text-brand hover:underline flex items-center gap-1 mx-auto">
                    <RotateCcw size={12} /> {t("LoginModal.resendCode")}
                  </button>
                )}
              </div>
              <button type="button" onClick={() => setStep("phone")} className={linkClass}>
                {t("LoginModal.changePhone")}
              </button>
            </form>
          </div>
        )}

        {step === "name" && (
          <div>
            <h2 className="text-xl font-bold mb-1">{t("LoginModal.welcome")}</h2>
            <p className="text-sm text-muted-foreground mb-6">{t("LoginModal.namePrompt")}</p>
            <form onSubmit={handleNameSubmit} className="space-y-4">
              <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)}
                placeholder={t("LoginModal.namePlaceholder")} className={inputClass} autoFocus />
              <button type="submit" disabled={loading}
                className="w-full bg-primary text-primary-foreground py-3 rounded-xl font-medium hover:bg-primary/90 transition disabled:opacity-50">
                {loading ? t("LoginModal.saving") : t("LoginModal.continue")}
              </button>
              <button type="button" onClick={() => { setStep("success"); setTimeout(handleClose, 1200); }} className={linkClass}>
                {t("LoginModal.skip")}
              </button>
            </form>
          </div>
        )}

        {step === "success" && (
          <div className="text-center py-4">
            <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
              <span className="text-3xl">✓</span>
            </div>
            <h2 className="text-xl font-bold mb-1">{t("LoginModal.successTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("LoginModal.successMessage")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
