import { useCallback, useEffect, useId, useRef, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { WhatsAppUsageTable, type UsageRow } from "./WhatsAppUsageTable";

type State = {
  configured: boolean;
  provider?: "evolution" | "ultramsg";
  instance_id?: string;
  token_last4?: string;
  sender_phone?: string | null;
  status?: string;
  platform_fallback: boolean;
  evolution_enabled: boolean;
};

const POLL_INTERVAL_MS = 3_000;
const QR_TIMEOUT_MS = 90_000;

/** Per-store WhatsApp sender managed via Evolution API QR pairing (with legacy connected UltraMsg display). */
export default function WhatsAppSection() {
  const { t } = useI18n();
  const titleId = useId();
  const { confirm, dialogProps } = useConfirm();
  const [state, setState] = useState<State | null>(null);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [qrAttempt, setQrAttempt] = useState(0);
  const [qrExpired, setQrExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const loadState = useCallback(async (): Promise<State | null> => {
    const res = await adminFetch(apiUrl("/admin/settings/whatsapp"));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = (await res.json()) as State;
    setState(next);
    return next;
  }, []);

  const loadAll = useCallback(async () => {
    const [nextState, usageRes] = await Promise.all([
      loadState(),
      adminFetch(apiUrl("/admin/settings/whatsapp/usage")),
    ]);
    if (nextState?.configured) {
      setQrBase64(null);
      setQrExpired(false);
    }
    if (usageRes.ok) {
      const body = (await usageRes.json()) as { rows?: UsageRow[] };
      setUsage(Array.isArray(body.rows) ? body.rows : []);
    }
  }, [loadState]);

  useEffect(() => {
    let active = true;
    void loadAll().catch(() => {
      if (active) setMessage({ text: tRef.current("Admin.Settings.networkError"), error: true });
    });
    return () => { active = false; };
  }, [loadAll]);

  useEffect(() => {
    if (!qrBase64) return;
    let active = true;
    const poll = setInterval(() => {
      void loadState().then((next) => {
        if (!active || !next) return;
        if (next.configured && next.status === "connected") {
          setQrBase64(null);
          setQrExpired(false);
          setMessage({ text: tRef.current("Admin.Settings.whatsappSaved"), error: false });
          void loadAll().catch(() => {});
        }
      }).catch(() => {});
    }, POLL_INTERVAL_MS);

    const timeout = setTimeout(() => {
      if (!active) return;
      clearInterval(poll);
      setQrBase64(null);
      setQrExpired(true);
    }, QR_TIMEOUT_MS);

    return () => {
      active = false;
      clearInterval(poll);
      clearTimeout(timeout);
    };
  }, [qrBase64, qrAttempt, loadState, loadAll]);

  async function connect() {
    setBusy(true);
    setMessage(null);
    setQrExpired(false);
    try {
      const res = await adminFetch(apiUrl("/admin/settings/whatsapp/connect"), { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { status?: string; qr_base64?: string | null; error?: string };
      if (!res.ok) {
        const key = body.error === "messaging_key_not_configured"
          ? "Admin.Settings.whatsappKeyMissing"
          : body.error === "evolution_not_configured"
            ? "Admin.Settings.whatsappUnavailable"
            : "Admin.Settings.saveFailed";
        setMessage({ text: t(key), error: true });
        return;
      }
      if (body.status === "connected") {
        setQrBase64(null);
        await loadAll();
        setMessage({ text: t("Admin.Settings.whatsappSaved"), error: false });
      } else if (body.qr_base64) {
        setQrBase64(body.qr_base64);
        setQrAttempt((n) => n + 1);
      } else {
        setMessage({ text: t("Admin.Settings.saveFailed"), error: true });
      }
    } catch {
      setMessage({ text: t("Admin.Settings.networkError"), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function performDisconnect() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch(apiUrl("/admin/settings/whatsapp"), { method: "DELETE" });
      if (res.ok) {
        setQrBase64(null);
        setQrExpired(false);
        await loadAll();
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

  function requestDisconnect() {
    confirm({
      title: t("Admin.Settings.whatsappDisconnectTitle"),
      message: t("Admin.Settings.whatsappDisconnectMessage"),
      destructive: true,
      onConfirm: () => { void performDisconnect(); },
    });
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

  const qrSrc = qrBase64
    ? (qrBase64.startsWith("data:") ? qrBase64 : `data:image/png;base64,${qrBase64}`)
    : null;

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-4" aria-labelledby={titleId}>
      <h2 id={titleId} className="text-base font-semibold tracking-[-0.01em] text-foreground">
        {t("Admin.Settings.whatsappTitle")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappHint")}</p>

      {(state?.status === "disconnected" || state?.status === "error") && (
        <Notice tone="warning" role={undefined} title={t("Admin.Settings.whatsappDisconnectedTitle")}>
          {state.platform_fallback
            ? t("Admin.Settings.whatsappDisconnectedFallback")
            : t("Admin.Settings.whatsappDisconnectedNoFallback")}
        </Notice>
      )}

      {state?.configured ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success" dot>{t("Admin.Settings.whatsappConnected")}</Badge>
            <span className="text-sm font-medium text-foreground">
              {state.sender_phone || (state.provider === "ultramsg" ? `${state.instance_id} · …${state.token_last4}` : state.instance_id)}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={sendTest}>
              {t("Admin.Settings.whatsappTest")}
            </Button>
            <Button type="button" variant="outlineDanger" disabled={busy} onClick={requestDisconnect}>
              {t("Admin.Settings.whatsappRemove")}
            </Button>
          </div>
        </div>
      ) : qrSrc ? (
        <div className="space-y-3">
          <img
            src={qrSrc}
            alt={t("Admin.Settings.whatsappQrAlt")}
            className="size-56 rounded-xl border border-border bg-white p-2 object-contain"
          />
          <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappQrHint")}</p>
          <Button type="button" variant="outline" disabled={busy} onClick={connect}>
            {t("Admin.Settings.whatsappRefreshQr")}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {qrExpired && (
            <Notice
              tone="warning"
              action={(
                <Button type="button" size="sm" disabled={busy} onClick={connect}>
                  {t("Admin.Settings.whatsappRefreshQr")}
                </Button>
              )}
            >
              {t("Admin.Settings.whatsappQrExpired")}
            </Notice>
          )}
          {state?.status !== "disconnected" && state?.status !== "error" && (
            <p className="text-sm font-medium text-foreground">
              {state?.platform_fallback
                ? t("Admin.Settings.whatsappPlatformFallback")
                : t("Admin.Settings.whatsappNotConnected")}
            </p>
          )}
          {state?.evolution_enabled ? (
            <Button type="button" disabled={busy} onClick={connect}>
              {busy ? t("Admin.Settings.whatsappConnecting") : t("Admin.Settings.whatsappConnect")}
            </Button>
          ) : state && (
            <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappUnavailable")}</p>
          )}
        </div>
      )}

      <p role="status" aria-live="polite" className={message?.error ? "text-sm text-destructive" : "text-sm text-foreground"}>
        {message?.text ?? ""}
      </p>

      <WhatsAppUsageTable usage={usage} />
      <ConfirmDialog {...dialogProps} />
    </section>
  );
}
