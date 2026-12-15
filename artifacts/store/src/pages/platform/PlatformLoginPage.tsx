import { useEffect, useState, type FormEvent } from "react";
import { DesignScope } from "@/components/design/DesignScope";
import { SatioWordmark } from "@/components/design/SatioWordmark";
import { dButtonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { getControlPlaneClient } from "@/lib/platform/client";
import { groupSecret, leave, nextStep, signInWithPassword, submitTotp, type PlatformStep } from "@/lib/platform/sign-in-flow";
import { cn } from "@/lib/utils";

/**
 * Platform sign-in, dark Design D (canvas boards 70 / M26): e-mail + password, then the authenticator code; the
 * first sign-in of an account shows the authenticator set-up (QR and manual key) before the code.
 * A failed first step never says which part was wrong.
 */
type View = "cred" | "totp" | "enroll" | "fail";

const BTN = dButtonVariants({ size: "xl", className: "w-full px-5 md:min-h-[54px] md:text-base" });
const LINK = "self-start rounded-sm text-sm font-semibold text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const BIG = "min-h-[52px] rounded-xl text-base";
const CODE = cn(BIG, "min-h-[60px] pl-[0.5em] text-center text-[28px] font-semibold tracking-[0.5em]");

export default function PlatformLoginPage() {
  const { t } = useI18n();
  const [view, setView] = useState<View>("cred");
  const [step, setStep] = useState<Extract<PlatformStep, { kind: "totp" | "enroll" }> | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);

  const apply = (next: PlatformStep) => {
    if (next.kind === "totp" || next.kind === "enroll") { setStep(next); setView(next.kind); setCode(""); return; }
    setView("fail");
  };

  // An Auth session that outlived the server session (8 h or 15 min idle): resume at the code step.
  useEffect(() => {
    let live = true;
    void getControlPlaneClient().auth.getSession().then(async ({ data }) => {
      if (!data.session || !live) return;
      const next = await nextStep();
      if (!live) return;
      if (next.kind === "totp") { setExpired(true); apply(next); }
      else if (next.kind === "enroll") apply(next);
      else void leave();
    });
    return () => { live = false; };
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(false);
    try { await work(); } catch { setView("fail"); } finally { setBusy(false); }
  };

  const submitCred = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { setExpired(false); apply(await signInWithPassword(email, password)); });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    if (!step) return;
    if (code.length !== 6) { setError(true); return; }
    void run(async () => {
      if (await submitTotp(step, code)) {
        // A full reload lets PlatformAuthProvider start with the server session already open.
        window.location.reload();
      } else setError(true);
    });
  };

  const restart = () => { void leave(); setStep(null); setPassword(""); setCode(""); setError(false); setView("cred"); };

  const codeField = (
    <Field label={t("Platform.login.codeLabel")}>
      <Input
        type="text" name="otp" data-testid="platform-code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}"
        maxLength={6} required autoFocus value={code} placeholder={t("Platform.login.codePlaceholder")}
        className={view === "totp" ? CODE : cn(BIG, "pl-[0.5em] text-center text-2xl font-semibold tracking-[0.5em]")}
        onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setError(false); }}
      />
    </Field>
  );
  const heading = (title: string, text: string) => (
    <div className="flex flex-col gap-2">
      <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-[30px]">{title}</h1>
      <p className="text-[15px] leading-normal text-muted-foreground">{text}</p>
    </div>
  );
  const alert = error ? <Notice tone="danger" className="py-2.5">{t("Platform.login.codeError")}</Notice> : null;

  return (
    <div className="platform-login-dark relative flex min-h-dvh flex-col items-center justify-center gap-6 px-6 py-16">
      <DesignScope />
      <span className="flex items-end gap-2.5">
        <SatioWordmark label={t("Platform.login.brandWordmark")} className="text-[28px] text-ink md:text-[30px]" />
        <span className="pb-0.5 text-xs text-muted-foreground md:text-[13px]">{t("Platform.login.brandSuffix")}</span>
      </span>
      <div className="d-rise flex w-full max-w-[420px] flex-col gap-5 md:rounded-[20px] md:border md:border-border md:bg-card md:p-8">
        {expired && view !== "fail" && (
          <div role="status" className="platform-login-expired rounded-xl px-3.5 py-3 text-sm leading-snug">{t("Platform.login.sessionExpired")}</div>
        )}
        {view === "cred" && (
          <form onSubmit={submitCred} className="flex flex-col gap-[18px]">
            {heading(t("Platform.login.title"), t("Platform.login.subtitle"))}
            <Field label={t("Platform.login.emailLabel")}>
              <Input type="email" name="email" autoComplete="username" spellCheck={false} required value={email}
                placeholder={t("Platform.login.emailPlaceholder")} className={BIG} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label={t("Platform.login.passwordLabel")}>
              <Input type="password" name="password" autoComplete="current-password" required value={password}
                className={BIG} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <button type="submit" disabled={busy} className={BTN}>{busy ? t("Platform.login.continuing") : t("Platform.login.continueBtn")}</button>
          </form>
        )}
        {view === "totp" && (
          <form onSubmit={submitCode} className="flex flex-col gap-[18px]">
            {heading(t("Platform.login.totpTitle"), t("Platform.login.totpSubtitle"))}
            {codeField}{alert}
            <button type="submit" disabled={busy} className={BTN}>{busy ? t("Platform.login.verifying") : t("Platform.login.signInBtn")}</button>
            <button type="button" onClick={restart} className={LINK}>{t("Platform.login.back")}</button>
          </form>
        )}
        {view === "enroll" && step?.kind === "enroll" && (
          <form onSubmit={submitCode} className="flex flex-col gap-[18px]">
            {heading(t("Platform.login.enrollTitle"), t("Platform.login.enrollSubtitle"))}
            <img src={step.qrCode} alt={t("Platform.login.qrAlt")} width={148} height={148} className="size-[148px] self-center rounded-[14px] bg-white p-3" />
            <p className="text-center text-[13px] leading-normal text-muted-foreground">
              {t("Platform.login.manualKeyPrefix")}
              <strong className="tracking-[0.06em] text-ink">{groupSecret(step.secret)}</strong>
            </p>
            {codeField}{alert}
            <button type="submit" disabled={busy} className={BTN}>{busy ? t("Platform.login.verifying") : t("Platform.login.enrollSubmit")}</button>
          </form>
        )}
        {view === "fail" && (
          <div className="flex flex-col gap-[18px]">
            {heading(t("Platform.login.failTitle"), t("Platform.login.failSubtitle"))}
            <button type="button" onClick={restart} className={dButtonVariants({ variant: "outline", size: "xl", className: "w-full" })}>
              {t("Platform.login.restart")}
            </button>
          </div>
        )}
      </div>
      <span className="text-xs text-subtle">{t("Platform.login.auditFooter")}</span>
    </div>
  );
}
