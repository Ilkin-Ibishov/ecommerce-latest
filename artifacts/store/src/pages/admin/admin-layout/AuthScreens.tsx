import { Link } from "wouter";
import { ShieldCheck, Truck } from "lucide-react";
import { LoginModal } from "@/components/auth/LoginModal";
import { useI18n } from "@/lib/i18n/context";

export function AdminLoading() {
  const { t } = useI18n();
  return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <p className="text-muted-foreground">{t("Admin.Layout.loading")}</p>
    </div>
  );
}

export function AdminErrorScreen({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4" role="alert">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-destructive/10 mb-4">
          <ShieldCheck size={28} className="text-destructive" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Common.error")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Common.networkError")}</p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition"
          >
            {t("Admin.Common.retry")}
          </button>
          <Link href="/az" className="text-sm text-muted-foreground hover:text-foreground transition">
            {t("Admin.Layout.returnToStore")}
          </Link>
        </div>
      </div>
    </div>
  );
}

export function AdminNotStaffScreen({ bootstrapAvailable, onSignOut }: { bootstrapAvailable: boolean; onSignOut: () => void }) {
  const { t } = useI18n();
  return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-muted mb-4">
          <ShieldCheck size={28} className="text-muted-foreground" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Layout.notAvailable")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Layout.notAvailableDescription")}</p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onSignOut}
            className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition"
          >
            {t("Admin.Layout.signOut")}
          </button>
          {bootstrapAvailable && (
            <Link href="/admin/setup"
              className="px-5 py-2.5 border border-border rounded-xl text-sm font-medium hover:bg-muted/50 transition block">
              {t("Admin.Layout.firstTimeSetup")}
            </Link>
          )}
          <Link href="/az" className="text-sm text-muted-foreground hover:text-foreground transition">
            {t("Admin.Layout.returnToStore")}
          </Link>
        </div>
      </div>
    </div>
  );
}

// A courier has no admin screens yet; their deliveries screen comes with delivery (slice S10).
export function AdminCourierScreen({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useI18n();
  return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4" data-testid="admin-courier-screen">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-500/10 mb-4">
          <Truck size={28} className="text-amber-500" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Layout.courierTitle")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Layout.courierDescription")}</p>
        <button
          type="button"
          onClick={onSignOut}
          className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition"
        >
          {t("Admin.Layout.signOut")}
        </button>
      </div>
    </div>
  );
}

export function AdminSignInScreen({
  bootstrapAvailable,
  loginOpen,
  setLoginOpen,
  onLoginSuccess,
}: {
  bootstrapAvailable: boolean;
  loginOpen: boolean;
  setLoginOpen: (open: boolean) => void;
  onLoginSuccess: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary/10 mb-4">
          <ShieldCheck size={28} className="text-brand" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Layout.adminAccessRequired")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Layout.signInDescription")}</p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setLoginOpen(true)}
            className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition">
            {t("Admin.Layout.signInWithPhone")}
          </button>
          {bootstrapAvailable && (
            <Link href="/admin/setup"
              className="px-5 py-2.5 border border-border rounded-xl text-sm font-medium hover:bg-muted/50 transition block">
              {t("Admin.Layout.firstTimeSetup")}
            </Link>
          )}
          <Link href="/az" className="text-sm text-muted-foreground hover:text-foreground transition">
            {t("Admin.Layout.returnToStore")}
          </Link>
        </div>
      </div>
      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={onLoginSuccess}
      />
    </div>
  );
}
