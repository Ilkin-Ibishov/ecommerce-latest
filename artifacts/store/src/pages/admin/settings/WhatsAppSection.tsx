import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

type State = {
  configured: boolean;
  instance_id?: string;
  token_last4?: string;
  platform_fallback: boolean;
};

/** The store's own UltraMsg instance. The token is write-only: the server never returns it. */
export default function WhatsAppSection() {
  const { t } = useI18n();
  const instanceId = useId();
  const tokenId = useId();
  const statusId = useId();
  const [state, setState] = useState<State | null>(null);
  const [instance, setInstance] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch(apiUrl("/admin/settings/whatsapp"));
    if (res.ok) setState((await res.json()) as State);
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

  const inputClass = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";

  return (
    <section className="bg-card border border-border rounded-xl p-5 space-y-4" aria-labelledby={`${statusId}-title`}>
      <h2 id={`${statusId}-title`} className="font-semibold text-base border-b border-border pb-2">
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
            className="px-4 py-2 text-sm font-medium rounded-lg bg-primary text-primary-foreground disabled:opacity-50"
          >
            {busy ? t("Admin.Settings.whatsappSaving") : t("Admin.Settings.whatsappSave")}
          </button>
          {state?.configured && (
            <>
              <button type="button" disabled={busy} onClick={sendTest} className="px-4 py-2 text-sm rounded-lg border border-border disabled:opacity-50">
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
    </section>
  );
}
