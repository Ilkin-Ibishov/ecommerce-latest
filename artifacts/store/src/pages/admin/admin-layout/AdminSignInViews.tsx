import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { dButtonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { platformDomain } from "@/lib/host-store";
import { cn } from "@/lib/utils";
import type { AdminSignInState } from "./useAdminSignIn";

const PRIMARY = dButtonVariants({ size: "xl", className: "w-full px-5 md:min-h-[54px] md:text-base" });
const LINK = "self-start rounded-sm text-sm font-semibold text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const BIG_INPUT = "min-h-[52px] rounded-xl text-base";
const NOTE = "text-[13px] leading-normal text-muted-foreground";

function Heading({ title, text }: { title: string; text: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink lg:text-[30px]">{title}</h1>
      <p className="text-[15px] leading-normal text-muted-foreground">{text}</p>
    </div>
  );
}

function Submit({ loading, label, busy }: { loading: boolean; label: string; busy: string }) {
  return (
    <button type="submit" disabled={loading} className={PRIMARY}>
      {loading ? busy : label}
    </button>
  );
}

function PhoneField({ s, autoFocus }: { s: AdminSignInState; autoFocus?: boolean }) {
  const { t } = useI18n();
  return (
    <Field label={t("Admin.Login.phoneLabel")}>
      <Input
        type="tel" name="phone" inputMode="tel" autoComplete="tel" spellCheck={false} autoFocus={autoFocus}
        placeholder={t("Admin.Login.phonePlaceholder")} value={s.phone} className={BIG_INPUT}
        onChange={(e) => s.setPhone(e.target.value)}
      />
    </Field>
  );
}

function Alert({ text }: { text: string }) {
  return text ? <Notice tone="danger" className="py-2.5">{text}</Notice> : null;
}

export function LoginView({ s, bootstrapAvailable }: { s: AdminSignInState; bootstrapAvailable: boolean }) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  return (
    <form onSubmit={s.submitLogin} className="flex flex-col gap-[18px]">
      <Heading title={t("Admin.Login.title")} text={t("Admin.Login.subtitle")} />
      <PhoneField s={s} />
      <Field label={t("Admin.Login.passwordLabel")}>
        <span className="relative block">
          <Input
            type={show ? "text" : "password"} name="password" autoComplete="current-password" required maxLength={128}
            value={s.password} className={cn(BIG_INPUT, "pr-20")} onChange={(e) => s.setPassword(e.target.value)}
          />
          <button
            type="button" aria-pressed={show}
            aria-label={show ? t("Admin.Login.hidePasswordAria") : t("Admin.Login.showPasswordAria")}
            onClick={() => setShow((v) => !v)}
            className="absolute right-2 top-1/2 h-10 -translate-y-1/2 rounded-lg px-2.5 text-[13px] font-semibold text-muted-foreground hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {show ? t("Admin.Login.hidePassword") : t("Admin.Login.showPassword")}
          </button>
        </span>
      </Field>
      <Alert text={s.error} />
      <Submit loading={s.loading} label={t("Admin.Login.submit")} busy={t("Admin.Login.submitting")} />
      <button type="button" data-testid="login-forgot" onClick={() => s.startRecovery(false)} className={LINK}>
        {t("Admin.Login.forgotPassword")}
      </button>
      <p className={NOTE}>
        {t("Admin.Login.firstTimePrefix")}
        <button type="button" data-testid="login-first" onClick={() => s.startRecovery(true)} className={cn(LINK, "inline text-[13px]")}>
          {t("Admin.Login.firstTimeAction")}
        </button>
        {t("Admin.Login.noStoreMiddle")}
        <a href={`https://${platformDomain()}`} className="font-semibold text-brand hover:underline">{t("Admin.Login.noStoreAction")}</a>
        {t("Admin.Login.noStoreEnd")}
      </p>
      {bootstrapAvailable && <Link href="/admin/setup" className={LINK}>{t("Admin.Layout.firstTimeSetup")}</Link>}
    </form>
  );
}

export function WaitView({ s }: { s: AdminSignInState }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-[18px]">
      <span aria-hidden="true" className="admin-signin-wait-icon flex size-12 items-center justify-center rounded-[14px] text-[22px] font-bold">!</span>
      <Heading title={t("Admin.Login.waitTitle")} text={t("Admin.Login.waitDescription").replace("{minutes}", String(s.waitMinutes))} />
      <p className={NOTE}>{t("Admin.Login.waitNote")}</p>
      <Alert text={s.error} />
      <button type="button" onClick={() => s.startRecovery(false)} className={PRIMARY}>{t("Admin.Login.waitAction")}</button>
      <button type="button" onClick={s.backToLogin} className={LINK}>{t("Admin.Login.backToLogin")}</button>
    </div>
  );
}

export function PhoneView({ s }: { s: AdminSignInState }) {
  const { t } = useI18n();
  return (
    <form onSubmit={s.submitPhone} className="flex flex-col gap-[18px]">
      <Heading
        title={s.first ? t("Admin.Login.firstPhoneTitle") : t("Admin.Login.forgotTitle")}
        text={s.first ? t("Admin.Login.firstPhoneDescription") : t("Admin.Login.forgotDescription")}
      />
      <PhoneField s={s} autoFocus />
      <Alert text={s.error} />
      <button type="submit" data-testid="login-get-code" disabled={s.loading} className={PRIMARY}>
        {s.loading ? t("Admin.Login.sendingCode") : t("Admin.Login.sendCode")}
      </button>
      <button type="button" onClick={s.backToLogin} className={LINK}>{t("Admin.Login.backToLogin")}</button>
    </form>
  );
}

export function NewPasswordView({ s }: { s: AdminSignInState }) {
  const { t } = useI18n();
  const submit = (e: FormEvent) => s.submitNewPassword(e);
  return (
    <form onSubmit={submit} className="flex flex-col gap-[18px]">
      <Heading
        title={s.first ? t("Admin.Login.firstPwTitle") : t("Admin.Login.newPwTitle")}
        text={s.first ? t("Admin.Login.firstPwSubtitle") : t("Admin.Login.newPwSubtitle")}
      />
      <Field label={t("Admin.Login.codeLabel")}>
        <Input
          type="text" name="otp" data-testid="login-code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}"
          maxLength={6} required autoFocus value={s.code} placeholder={t("Admin.Login.codePlaceholder")}
          className={cn(BIG_INPUT, "pl-[0.4em] text-center text-2xl font-semibold tracking-[0.4em]")}
          onChange={(e) => s.setCode(e.target.value)}
        />
      </Field>
      <Field label={t("Admin.Login.newPasswordLabel")} hint={t("Admin.Login.passwordRules")}>
        <Input
          type="password" name="new-password" autoComplete="new-password" required minLength={8} maxLength={128}
          value={s.newPassword} className={BIG_INPUT} onChange={(e) => s.setNewPassword(e.target.value)}
        />
      </Field>
      <Alert text={s.error} />
      <Submit loading={s.loading} label={t("Admin.Login.saveAndSignIn")} busy={t("Admin.Login.submitting")} />
      <p className={NOTE}>{t("Admin.Login.codeExpiryHint")}</p>
      {s.cooldown > 0 ? (
        <p className="tabular text-sm text-muted-foreground" aria-live="polite">
          {t("Admin.Login.resendCountdown").replace("{seconds}", String(s.cooldown))}
        </p>
      ) : (
        <button type="button" onClick={() => void s.sendCode()} className={LINK}>{t("Admin.Login.resendNow")}</button>
      )}
    </form>
  );
}
