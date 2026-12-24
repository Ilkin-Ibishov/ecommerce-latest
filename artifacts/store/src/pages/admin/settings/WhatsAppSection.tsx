import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
import type { MessageKey } from "@/lib/i18n/messages/schema";

type State = {
  configured: boolean;
  instance_id?: string;
  token_last4?: string;
  platform_fallback: boolean;
};

type UsageRow = { type: string; this_month: number; last_month: number };

const USAGE_TYPE_KEYS: Record<string, MessageKey> = {
  shipped: "Admin.Settings.whatsappUsageTypeShipped",
  status_changed_old: "Admin.Settings.whatsappUsageTypeOldStatus",
  otp_code: "Admin.Settings.whatsappUsageTypeOtp",
  owner_delivery_failed: "Admin.Settings.whatsappUsageTypeOwner",
  order_confirmed: "Admin.Settings.whatsappUsageTypeOrderConfirmed",
  delivery_fee_set: "Admin.Settings.whatsappUsageTypeDeliveryFee",
};

/** The store's own UltraMsg instance. The token is write-only: the server never returns it. */
export default function WhatsAppSection() {
  const { t } = useI18n();
  const instanceId = useId();
  const tokenId = useId();
  const statusId = useId();
  const [state, setState] = useState<State | null>(null);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [instance, setInstance] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    const [res, usageRes] = await Promise.all([
      adminFetch(apiUrl("/admin/settings/whatsapp")),
      adminFetch(apiUrl("/admin/settings/whatsapp/usage")),
    ]);
    if (res.ok) setState((await res.json()) as State);
    if (usageRes.ok) {
      const body = (await usageRes.json()) as { rows?: UsageRow[] };
      setUsage(Array.isArray(body.rows) ? body.rows : []);
    }
  }, []);

  useEffect(() => {
    void load().catch(() => setMessage({ text: t("Admin.Settings.networkError"), error: true }));
  }, [load, t]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch(apiUrl("/admin/settings/whatsapp"), {
        method: "PUT",
        body: JSON.stringify({ instance_id: instance.trim(), token: token.trim() }),
      });
      if (res.ok) {
        setToken("");
        setInstance("");
        setState((await res.json()) as State);
        setMessage({ text: t("Admin.Settings.whatsappSaved"), error: false });
      } else {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        const key =
          body.error === "whatsapp_credentials_invalid"
            ? "Admin.Settings.whatsappInvalid"
            : body.error === "messaging_key_not_configured"
              ? "Admin.Settings.whatsappKeyMissing"
              : "Admin.Settings.saveFailed";
        setMessage({ text: t(key), error: true });
      }
    } catch {
      setMessage({ text: t("Admin.Settings.networkError"), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch(apiUrl("/admin/settings/whatsapp"), { method: "DELETE" });
      if (res.ok) {
        await load();
        setMessage({ text: t("Admin.Settings.whatsappRemoved"), error: false });
      } else {
        setMessage({ text: t("Admin.Settings.saveFailed"), error: true });
      }
    } catch {
      setMessage({ text: t("Admin.Settings.networkError"), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch(apiUrl("/admin/settings/whatsapp/test"), { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean };
      setMessage(
        res.ok && body.ok
          ? { text: t("Admin.Settings.whatsappTestSent"), error: false }
          : { text: t("Admin.Settings.saveFailed"), error: true },
      );
    } catch {
      setMessage({ text: t("Admin.Settings.networkError"), error: true });
    } finally {
      setBusy(false);
    }
  }

  const inputClass = controlVariantsD();

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-4" aria-labelledby={`${statusId}-title`}>
      <h2 id={`${statusId}-title`} className="text-base font-semibold tracking-[-0.01em] text-foreground">
        {t("Admin.Settings.whatsappTitle")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappHint")}</p>

      <p className="text-sm font-medium">
        {state?.configured
          ? `${t("Admin.Settings.whatsappConnected")}: ${state.instance_id} · …${state.token_last4}`
          : state?.platform_fallback
            ? t("Admin.Settings.whatsappPlatformFallback")
            : t("Admin.Settings.whatsappNotConnected")}
      </p>

      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={instanceId} className="text-sm font-medium">{t("Admin.Settings.whatsappInstance")}</label>
          <input
            id={instanceId}
            className={inputClass}
            value={instance}
            onChange={(e) => setInstance(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={tokenId} className="text-sm font-medium">{t("Admin.Settings.whatsappToken")}</label>
          <input
            id={tokenId}
            type="password"
            className={inputClass}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
          <p className="text-xs text-muted-foreground">{t("Admin.Settings.whatsappTokenHint")}</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className={dButtonVariants()}
          >
            {busy ? t("Admin.Settings.whatsappSaving") : t("Admin.Settings.whatsappSave")}
          </button>
          {state?.configured && (
            <>
              <button type="button" disabled={busy} onClick={sendTest} className={dButtonVariants({ variant: "outline" })}>
                {t("Admin.Settings.whatsappTest")}
              </button>
              <button type="button" disabled={busy} onClick={remove} className="px-4 py-2 text-sm rounded-lg border border-border text-destructive disabled:opacity-50">
                {t("Admin.Settings.whatsappRemove")}
              </button>
            </>
          )}
        </div>
      </form>

      <p role="status" aria-live="polite" className={message?.error ? "text-sm text-destructive" : "text-sm"}>
        {message?.text ?? ""}
      </p>

      <div className="space-y-2 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-foreground">{t("Admin.Settings.whatsappUsageTitle")}</h3>
        {usage.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappUsageEmpty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{t("Admin.Settings.whatsappUsageType")}</th>
                  <th className="py-2 px-2 text-right font-medium">{t("Admin.Settings.whatsappUsageThisMonth")}</th>
                  <th className="py-2 pl-2 text-right font-medium">{t("Admin.Settings.whatsappUsageLastMonth")}</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((row) => {
                  const key = USAGE_TYPE_KEYS[row.type];
                  return (
                    <tr key={row.type} className="border-b border-border last:border-0">
                      <td className="py-2 pr-4 text-foreground">{key ? t(key) : row.type}</td>
                      <td className="py-2 px-2 text-right tabular">{row.this_month}</td>
                      <td className="py-2 pl-2 text-right tabular text-muted-foreground">{row.last_month}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
