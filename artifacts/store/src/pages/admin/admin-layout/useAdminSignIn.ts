import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import {
  formatPhone, isValidPhone, passwordSignIn, requestCode, startSession, verifyCode, type SignInResult,
} from "@/components/auth/login-flow";

export type SignInView = "login" | "wait" | "phone" | "newpw";

/**
 * State and calls of the full-page admin sign-in (boards 69 / M25). Uses the same API as the storefront window
 * (login-flow.ts): phone + password, a WhatsApp code that sets a new password (forgot / first sign-in), and the
 * 15/30/60 minute wait. A good sign-in goes straight to the panel (`onSuccess`), with no confirmation screen.
 */
export function useAdminSignIn(onSuccess: () => void) {
  const { t } = useI18n();
  const [view, setView] = useState<SignInView>("login");
  const [first, setFirst] = useState(false);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [waitMinutes, setWaitMinutes] = useState(15);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const fail = (key: MessageKey, minutes?: number) =>
    setError(t(key).replace("{minutes}", String(minutes ?? "")));

  const run = async (work: () => Promise<void>) => {
    setError("");
    setLoading(true);
    try { await work(); } catch { fail("StoreBuy.states.networkError"); } finally { setLoading(false); }
  };

  const finish = async (result: SignInResult) => {
    if (!result.ok) {
      if (result.key === "PasswordLogin.tooManyAttempts") { setWaitMinutes(result.minutes ?? 15); setView("wait"); return; }
      if (result.key === "PasswordLogin.wrongCredentials") { setError(t("Admin.Login.wrongCredentials")); return; }
      fail(result.key, result.minutes);
      if (result.restart) setView("phone");
      return;
    }
    await startSession(result, null);
    onSuccess();
  };

  const submitLogin = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const formatted = formatPhone(phone);
      if (!isValidPhone(formatted)) { fail("PasswordLogin.invalidPhone"); return; }
      await finish(await passwordSignIn(formatted, password));
    });
  };

  const sendCode = () => run(async () => {
    const formatted = formatPhone(phone);
    if (!isValidPhone(formatted)) { fail("PasswordLogin.invalidPhone"); return; }
    const problem = await requestCode(formatted);
    if (problem) { fail(problem); return; }
    setCode(""); setNewPassword(""); setView("newpw"); setCooldown(60);
  });

  /** "Forgot password" and "first time": a typed phone sends the code at once, otherwise ask for it first. */
  const startRecovery = (isFirst: boolean) => {
    setFirst(isFirst);
    setError("");
    if (isValidPhone(formatPhone(phone))) void sendCode(); else setView("phone");
  };

  const submitPhone = (e: FormEvent) => { e.preventDefault(); void sendCode(); };

  const submitNewPassword = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (code.length !== 6) { fail("PasswordLogin.codeInvalid"); return; }
      if (!newPassword) { fail("PasswordLogin.tooShort"); return; }
      await finish(await verifyCode(formatPhone(phone), code, newPassword));
    });
  };

  const backToLogin = () => { setError(""); setView("login"); };

  return {
    view, first, phone, password, code, newPassword, error, loading, waitMinutes, cooldown,
    setPhone: (v: string) => { setPhone(v); setError(""); },
    setPassword: (v: string) => { setPassword(v); setError(""); },
    setCode: (v: string) => { setCode(v.replace(/\D/g, "").slice(0, 6)); setError(""); },
    setNewPassword: (v: string) => { setNewPassword(v); setError(""); },
    submitLogin, submitPhone, submitNewPassword, sendCode, startRecovery, backToLogin,
  };
}

export type AdminSignInState = ReturnType<typeof useAdminSignIn>;
