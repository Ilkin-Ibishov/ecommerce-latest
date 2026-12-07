import { apiFetch } from "@/lib/api-client";
import { useState } from "react";
import { useLocation } from "wouter";
import { ShieldCheck, Loader2, Eye, EyeOff } from "lucide-react";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { getStoredLocale } from "@/lib/admin-locale";
import type { MessageKey } from "@/lib/i18n/messages";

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
    <I18nProvider locale={getStoredLocale()}>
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
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-4">
      <div className="w-full max-w-md">
        <div className="bg-card border border-border rounded-2xl p-8 shadow-lg space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary/10 mb-2">
              <ShieldCheck size={28} className="text-primary" />
            </div>
            <h1 className="text-2xl font-bold">{t("Admin.Setup.title")}</h1>
            <p className="text-sm text-muted-foreground">
              {t("Admin.Setup.description")}
            </p>
          </div>

          {status === "done" ? (
            <div className="space-y-4">
              <div
                role="status"
                className="bg-green-500/10 border border-green-500/30 rounded-xl p-4 text-sm text-green-400"
              >
                {message}
              </div>
              <p className="text-sm text-muted-foreground text-center">
                {t("Admin.Setup.successInstruction")}
              </p>
              <button
                type="button"
                onClick={handleSignIn}
                className="w-full py-2.5 bg-primary text-primary-foreground rounded-xl font-medium hover:bg-primary/90 transition"
              >
                {t("Admin.Setup.signInNow")}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="setup-phone" className="block text-xs text-muted-foreground mb-1.5">
                  {t("Admin.Setup.phoneLabel")} <span className="text-red-400" aria-hidden="true">*</span>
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
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <p id="setup-phone-hint" className="text-xs text-muted-foreground mt-1">
                  {t("Admin.Setup.phoneHint")}
                </p>
              </div>

              <div>
                <label htmlFor="setup-name" className="block text-xs text-muted-foreground mb-1.5">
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
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label htmlFor="setup-secret" className="block text-xs text-muted-foreground mb-1.5">
                  {t("Admin.Coupons.labelCode")} <span className="text-red-400" aria-hidden="true">*</span>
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
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((prev) => !prev)}
                    aria-pressed={showSecret}
                    aria-label={`${t("Platform.actions.viewDetail")}: ${t("Admin.Coupons.labelCode")}`}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition"
                  >
                    {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {status === "error" && (
                <div
                  role="alert"
                  className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-sm text-red-400"
                >
                  {message}
                </div>
              )}

              <button
                type="submit"
                disabled={status === "loading" || !phone.trim() || !secret.trim()}
                className="w-full py-2.5 bg-primary text-primary-foreground rounded-xl font-medium hover:bg-primary/90 transition disabled:opacity-50 flex items-center justify-center gap-2"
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
