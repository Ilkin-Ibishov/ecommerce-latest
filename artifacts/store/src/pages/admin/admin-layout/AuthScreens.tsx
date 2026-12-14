import type { ReactNode } from "react";
import { Link } from "wouter";
import { Lock, ShieldCheck, WifiOff } from "lucide-react";
import { LoginModal } from "@/components/auth/LoginModal";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { CourierDeliveriesScreen } from "../courier/CourierDeliveriesScreen";
import { BrandMark } from "./BrandMark";

const PRIMARY = "d-press flex h-[52px] w-full items-center justify-center rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:h-12 md:rounded-[10px] md:text-[15px]";
const SECONDARY = "d-press flex h-12 w-full items-center justify-center rounded-xl border border-input bg-card px-5 text-[15px] font-semibold text-ink outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:h-11 md:rounded-[10px] md:text-sm";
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
        {t("Admin.Layout.loading")}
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

export function AdminSignInScreen({
  bootstrapAvailable,
  loginOpen,
  setLoginOpen,
  onLoginSuccess,
  storeName,
  logoUrl,
}: {
  bootstrapAvailable: boolean;
  loginOpen: boolean;
  setLoginOpen: (open: boolean) => void;
  onLoginSuccess: () => void;
  storeName?: string;
  logoUrl?: string | null;
}) {
  const { t } = useI18n();
  return (
    <AuthFrame footnote={t("Admin.Shell.signInFootnote")}>
      {storeName ? (
        <BrandMark name={storeName} logoUrl={logoUrl} className="size-12 rounded-[14px] text-lg" />
      ) : (
        <AuthIcon><ShieldCheck size={24} strokeWidth={1.8} /></AuthIcon>
      )}
      <div className="flex flex-col gap-2">
        {storeName && <p className="text-sm font-medium text-muted-foreground">{storeName}</p>}
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.01em] text-ink">{t("Admin.Layout.adminAccessRequired")}</h1>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{t("Admin.Layout.signInDescription")}</p>
      </div>
      <div className="flex flex-col gap-3 pt-1">
        <button type="button" onClick={() => setLoginOpen(true)} className={PRIMARY}>
          {t("Admin.Layout.signInWithPhone")}
        </button>
        {bootstrapAvailable && (
          <Link href="/admin/setup" className={SECONDARY}>{t("Admin.Layout.firstTimeSetup")}</Link>
        )}
        <Link href="/az" className={QUIET}>{t("Admin.Layout.returnToStore")}</Link>
      </div>
      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={onLoginSuccess}
        requirePassword
      />
    </AuthFrame>
  );
}

/** A seller opened an owner-only page by its address (the menu never shows it to them). */
export function AdminOwnerOnlyScreen() {
  const { t } = useI18n();
  return (
    <section className="d-rise flex min-h-[360px] flex-col items-start justify-center gap-3 py-10 md:max-w-xl md:py-16">
      <AuthIcon><Lock size={24} strokeWidth={1.8} /></AuthIcon>
      <h2 className="pt-2 text-2xl font-bold tracking-[-0.01em] text-ink">{t("Admin.Layout.notAvailable")}</h2>
      <p className="max-w-[520px] text-[15px] leading-relaxed text-muted-foreground">{t("Admin.Shell.ownerOnlyText")}</p>
      <div className="flex w-full flex-col gap-2 pt-2 sm:w-auto sm:flex-row">
        <Link href="/admin/counter" className={cn(PRIMARY, "sm:h-11 sm:w-auto sm:rounded-[10px] sm:text-[15px]")}>{t("Admin.Shell.goCounter")}</Link>
        <Link href="/admin/orders" className={cn(SECONDARY, "sm:h-11 sm:w-auto")}>{t("Admin.Nav.orders")}</Link>
      </div>
    </section>
  );
}
