import { useI18n } from "@/lib/i18n/context";
import { LocaleSwitcher } from "@/components/admin/LocaleSwitcher";
import { SatioWordmark } from "@/components/design/SatioWordmark";
import { platformSupportWhatsapp } from "@/lib/host-store";
import { BrandMark } from "./BrandMark";
import { useAdminSignIn } from "./useAdminSignIn";
import { LoginView, NewPasswordView, PhoneView, WaitView } from "./AdminSignInViews";

/**
 * Full-page admin sign-in from canvas boards 69 (desktop, teal side panel) and M25 (phone, white page).
 * The Satio teal is set only inside `.admin-signin-theme`, so the store badge keeps the shop's own accent.
 */
export function AdminSignInPage({
  bootstrapAvailable, onLoginSuccess, storeName, logoUrl, expired = false, adminLocale, onChangeLocale,
}: {
  bootstrapAvailable: boolean;
  onLoginSuccess: () => void;
  storeName?: string;
  logoUrl?: string | null;
  expired?: boolean;
  adminLocale?: string;
  onChangeLocale?: (locale: string) => void;
}) {
  const { t, locale } = useI18n();
  const s = useAdminSignIn(onLoginSuccess);
  const wordmark = t("Admin.Login.brandWordmark");
  // #757: empty hides the help line rather than showing a made-up number.
  const supportPhone = platformSupportWhatsapp();
  return (
    <div className="admin-theme grid min-h-dvh bg-background text-foreground lg:grid-cols-[560px_minmax(0,1fr)]">
      <aside className="admin-signin-aside hidden min-h-dvh flex-col justify-between px-14 py-12 lg:flex">
        <SatioWordmark label={wordmark} className="text-[34px]" />
        <div className="flex max-w-[400px] flex-col gap-[18px]">
          <h2 className="text-4xl font-semibold leading-[1.15] tracking-[-0.02em]">{t("Admin.Login.asideTitle")}</h2>
          <p className="admin-signin-aside-sub text-base leading-relaxed">{t("Admin.Login.asideSubtitle")}</p>
        </div>
        {supportPhone ? (
          <span className="admin-signin-aside-help text-[13px]">{t("Admin.Login.asideHelp").replace("{phone}", supportPhone)}</span>
        ) : <span />}
      </aside>
      <main className="flex justify-center px-6 pb-8 pt-14 lg:items-center lg:px-10 lg:py-16">
        <div className="d-rise flex w-full max-w-[400px] flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <SatioWordmark label={wordmark} className="admin-signin-theme text-[28px] text-brand lg:hidden" />
            {onChangeLocale && (
              <div className="ml-auto">
                <LocaleSwitcher
                  current={adminLocale ?? locale}
                  onChange={onChangeLocale}
                  locales={["az", "ru"]}
                />
              </div>
            )}
          </div>
          {expired && s.view === "login" && (
            <div role="status" className="admin-signin-expired rounded-xl px-3.5 py-3 text-sm leading-snug">
              {t("Admin.Login.sessionExpired")}
            </div>
          )}
          {storeName && s.view === "login" && (
            <span className="inline-flex items-center gap-2 self-start rounded-full bg-muted py-1.5 pl-1.5 pr-3 text-[13px] font-semibold text-ink">
              <BrandMark name={storeName} logoUrl={logoUrl} className="size-[22px] rounded-[7px] text-[11px]" />
              {storeName} · {t("Admin.Login.storeBadgeSuffix")}
            </span>
          )}
          <div className="admin-signin-theme">
            {s.view === "login" && <LoginView s={s} bootstrapAvailable={bootstrapAvailable} />}
            {s.view === "wait" && <WaitView s={s} />}
            {s.view === "phone" && <PhoneView s={s} />}
            {s.view === "newpw" && <NewPasswordView s={s} />}
          </div>
        </div>
      </main>
    </div>
  );
}
