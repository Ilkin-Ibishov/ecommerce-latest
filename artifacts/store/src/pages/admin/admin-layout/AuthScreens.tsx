import type { ReactNode } from "react";
import { Link } from "wouter";
import { Lock, WifiOff } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { CourierDeliveriesScreen } from "../courier/CourierDeliveriesScreen";
import { AdminSignInPage } from "./AdminSignInPage";

import { dButtonVariants } from "@/components/ui/button";
const PRIMARY = dButtonVariants({ size: "xl", className: "w-full px-5 md:min-h-12 md:text-[15px]" });
const SECONDARY = dButtonVariants({ variant: "outline", size: "touch", className: "w-full font-semibold md:min-h-11 md:text-sm" });
const QUIET = "self-center text-sm text-muted-foreground transition-colors hover:text-ink";

/**
 * Shared frame of the screens shown before the admin opens: white on phones (content from the
 * top, like the staff sign-in board), a white card on a grey page on tablets and desktops.
 */
function AuthFrame({ children, role, footnote }: { children: ReactNode; role?: "alert"; footnote?: ReactNode }) {
  return (
    <div className="admin-theme flex min-h-dvh justify-center bg-background text-foreground md:items-center md:bg-muted md:p-6">
      <div
        role={role}
        className="d-rise flex w-full max-w-[420px] flex-col gap-5 px-6 pb-8 pt-14 md:rounded-2xl md:border md:border-border md:bg-card md:px-8 md:py-9"
      >
        {children}
        {footnote && <p className="mt-auto pt-6 text-center text-xs text-muted-foreground md:mt-0 md:pt-1">{footnote}</p>}
      </div>
    </div>
  );
}

function AuthIcon({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "danger" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-12 items-center justify-center rounded-[14px]",
        tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-secondary text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function AuthText({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[26px] font-bold leading-tight tracking-[-0.01em] text-ink">{title}</h1>
      <p className="text-[15px] leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}

export function AdminLoading() {
  const { t } = useI18n();
  return (
    <div className="admin-theme flex min-h-dvh items-center justify-center bg-background text-foreground">
      <p className="flex items-center gap-3 text-sm text-muted-foreground animate-[d-fade_220ms_var(--d-ease)_300ms_both] motion-reduce:animate-none">
        <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-input border-t-foreground motion-reduce:animate-none" />
        {/* Common, not Admin: this screen shows while the admin dictionary may still be loading. */}
        {t("Common.loading")}
      </p>
    </div>
  );
}

export function AdminErrorScreen({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <AuthFrame role="alert">
      <AuthIcon tone="danger"><WifiOff size={24} strokeWidth={1.8} /></AuthIcon>
      <AuthText title={t("Admin.Common.error")} text={t("Admin.Common.networkError")} />
      <div className="flex flex-col gap-3 pt-1">
        <button type="button" onClick={onRetry} className={cn(PRIMARY, "bg-foreground text-background")}>
          {t("Admin.Common.retry")}
        </button>
        <Link href="/az" className={QUIET}>{t("Admin.Layout.returnToStore")}</Link>
      </div>
    </AuthFrame>
  );
}

export function AdminNotStaffScreen({ bootstrapAvailable, onSignOut }: { bootstrapAvailable: boolean; onSignOut: () => void }) {
  const { t } = useI18n();
  return (
    <AuthFrame footnote={t("Admin.Shell.askOwner")}>
      <AuthIcon><Lock size={24} strokeWidth={1.8} /></AuthIcon>
      <AuthText title={t("Admin.Layout.notAvailable")} text={t("Admin.Layout.notAvailableDescription")} />
      <div className="flex flex-col gap-3 pt-1">
        <button type="button" onClick={onSignOut} className={PRIMARY}>{t("Admin.Layout.signOut")}</button>
        {bootstrapAvailable && (
          <Link href="/admin/setup" className={SECONDARY}>{t("Admin.Layout.firstTimeSetup")}</Link>
        )}
        <Link href="/az" className={QUIET}>{t("Admin.Layout.returnToStore")}</Link>
      </div>
    </AuthFrame>
  );
}

// A courier has no admin screens yet; their deliveries screen comes with delivery (slice S10).
/** S10: a courier signs in to the same admin address and gets their own deliveries, nothing else. */
export function AdminCourierScreen({ onSignOut }: { onSignOut: () => void }) {
  return <CourierDeliveriesScreen onSignOut={onSignOut} />;
}

export function AdminSignInScreen(props: {
  bootstrapAvailable: boolean;
  onLoginSuccess: () => void;
  storeName?: string;
  logoUrl?: string | null;
  expired?: boolean;
  adminLocale?: string;
  onChangeLocale?: (locale: string) => void;
}) {
  return <AdminSignInPage {...props} />;
}

/** #541: a team member opened, by its address, a page their role does not allow (the menu never shows it). */
export function AdminOwnerOnlyScreen({ homeHref }: { homeHref: string | null }) {
  const { t } = useI18n();
  return (
    <section className="d-rise flex min-h-[360px] flex-col items-start justify-center gap-3 py-10 md:max-w-xl md:py-16">
      <AuthIcon><Lock size={24} strokeWidth={1.8} /></AuthIcon>
      <h2 className="pt-2 text-2xl font-bold tracking-[-0.01em] text-ink">{t("Admin.Layout.notAvailable")}</h2>
      <p className="max-w-[520px] text-[15px] leading-relaxed text-muted-foreground">{t("Admin.Shell.ownerOnlyText")}</p>
      {homeHref && (
        <div className="flex w-full flex-col gap-2 pt-2 sm:w-auto sm:flex-row">
          <Link href={homeHref} className={cn(PRIMARY, "sm:h-11 sm:w-auto sm:rounded-[10px] sm:text-[15px]")}>{t("Admin.Shell.goHome")}</Link>
        </div>
      )}
    </section>
  );
}

/** §9.5 fallback: an employee whose store role holds no key sees nothing in the menu. */
export function AdminEmptyRoleScreen() {
  const { t } = useI18n();
  return (
    <section className="d-rise flex min-h-[360px] flex-col items-start justify-center gap-3 py-10 md:max-w-xl md:py-16">
      <AuthIcon><Lock size={24} strokeWidth={1.8} /></AuthIcon>
      <h2 className="pt-2 text-2xl font-bold tracking-[-0.01em] text-ink">{t("Admin.Shell.emptyRoleTitle")}</h2>
      <p className="max-w-[520px] text-[15px] leading-relaxed text-muted-foreground">{t("Admin.Shell.emptyRoleText")}</p>
    </section>
  );
}
