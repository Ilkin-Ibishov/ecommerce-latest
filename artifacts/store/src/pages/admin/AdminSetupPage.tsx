import { apiFetch } from "@/lib/api-client";
import { useState } from "react";
import { useLocation } from "wouter";
import { ShieldCheck, Loader2, Eye, EyeOff } from "lucide-react";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { getStoredLocale } from "@/lib/admin-locale";
import type { MessageKey } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";

import { DesignScope } from "@/components/design/DesignScope";
import { dButtonVariants } from "@/components/ui/button";
import { D_HINT, D_LABEL } from "@/lib/design/d-classes";
import { controlVariantsD } from "@/components/ui/input";
export function bootstrapErrorKey(error: unknown, status?: number): MessageKey {
  if (typeof error === "string") {
    if (error === "invalid_phone") return "Admin.Users.error.invalid_phone";
    if (error === "phone_reserved") return "Admin.Users.error.phone_reserved";
    if (error === "phone is required" || error === "phone_required") return "Checkout.fieldRequired";
    if (error === "bootstrap_disabled" || error === "An admin already exists. Bootstrap is disabled.") {
      return "Admin.Setup.description";
    }
    if (error === "Forbidden" || error === "forbidden") return "Admin.Counter.notAllowed";
  }
  if (status === 403) return "Admin.Counter.notAllowed";
  return "Admin.Setup.errorFallback";
}

// /admin/setup renders outside AdminLayout, so it brings its own provider with the admin's chosen locale.
export default function AdminSetupPage() {
  return (
    <I18nProvider locale={getStoredLocale()} includeAdmin>
      <DesignScope />
      <AdminSetupForm />
    </I18nProvider>
  );
}

function AdminSetupForm() {
  const [, navigate] = useLocation();
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !secret.trim()) return;
    setStatus("loading");
    setMessage("");

    try {
      const res = await apiFetch("/bootstrap/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phone.trim(),
          name: name.trim(),
          secret,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: unknown };

      if (!res.ok) {
        setStatus("error");
        setMessage(t(bootstrapErrorKey(data.error, res.status)));
        return;
      }

      setStatus("done");
      setMessage(t("Admin.Setup.successFallback"));
    } catch {
      setStatus("error");
      setMessage(t("Admin.Setup.networkError"));
    }
  };

  const handleSignIn = () => {
    // Navigate to store — user clicks the sign-in icon in the header
    navigate("/az");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-secondary p-4 text-foreground">
      <div className="d-rise w-full max-w-md">
        <div className="space-y-6 rounded-2xl border border-border bg-card p-6 sm:p-8">
          <div className="text-center space-y-2">
            <div className="mb-2 inline-flex size-14 items-center justify-center rounded-full bg-secondary">
              <ShieldCheck size={28} className="text-foreground" aria-hidden="true" />
            </div>
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px]">{t("Admin.Setup.title")}</h1>
            <p className="text-sm text-muted-foreground">
              {t("Admin.Setup.description")}
            </p>
          </div>

          {status === "done" ? (
            <div className="space-y-4">
              <div
                role="status"
                className="d-pop rounded-[10px] bg-success/10 p-4 text-sm text-success"
              >
                {message}
              </div>
              <p className="text-sm text-muted-foreground text-center">
                {t("Admin.Setup.successInstruction")}
              </p>
              <button
                type="button"
                onClick={handleSignIn}
                className={cn(dButtonVariants(), "w-full")}
              >
                {t("Admin.Setup.signInNow")}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="setup-phone" className={D_LABEL}>
                  {t("Admin.Setup.phoneLabel")} <span className="text-destructive" aria-hidden="true">*</span>
                </label>
                <input
                  id="setup-phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+994501234567"
                  aria-describedby="setup-phone-hint"
                  required
                  className={cn(controlVariantsD(), "w-full")}
                />
                <p id="setup-phone-hint" className={D_HINT}>
                  {t("Admin.Setup.phoneHint")}
                </p>
              </div>

              <div>
                <label htmlFor="setup-name" className={D_LABEL}>
                  {t("Admin.Setup.nameLabel")}
                </label>
                <input
                  id="setup-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("Admin.Setup.namePlaceholder")}
                  className={cn(controlVariantsD(), "w-full")}
                />
              </div>

              <div>
                <label htmlFor="setup-secret" className={D_LABEL}>
                  {t("Admin.Coupons.labelCode")} <span className="text-destructive" aria-hidden="true">*</span>
                </label>
                <div className="relative">
                  <input
                    id="setup-secret"
                    name="secret"
                    type={showSecret ? "text" : "password"}
                    autoComplete="one-time-code"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder={t("Auth.enterCode")}
                    required
                    className={cn(controlVariantsD(), "w-full pr-12")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((prev) => !prev)}
                    aria-pressed={showSecret}
                    aria-label={`${t("Platform.actions.viewDetail")}: ${t("Admin.Coupons.labelCode")}`}
                    className="absolute right-0 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {status === "error" && (
                <div
                  role="alert"
                  className="d-fade rounded-[10px] bg-destructive/10 p-3 text-sm text-destructive"
                >
                  {message}
                </div>
              )}

              <button
                type="submit"
                disabled={status === "loading" || !phone.trim() || !secret.trim()}
                className={cn(dButtonVariants(), "w-full")}
              >
                {status === "loading" ? (
                  <><Loader2 size={16} className="animate-spin" /> {t("Admin.Setup.creatingAccount")}</>
                ) : (
                  t("Admin.Setup.createAccount")
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
