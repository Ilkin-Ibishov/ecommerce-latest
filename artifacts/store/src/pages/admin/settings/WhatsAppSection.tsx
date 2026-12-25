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
const BASE64_RE = /^[A-Za-z0-9+/]+=*$/;
const MAX_QR_BASE64_LEN = 65_536;

function safePngDataUrl(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.startsWith("data:image/png;base64,")
    ? raw.slice("data:image/png;base64,".length).trim()
    : raw.trim();
  if (!cleaned || cleaned.length > MAX_QR_BASE64_LEN || !BASE64_RE.test(cleaned)) return null;
  return `data:image/png;base64,${cleaned}`;
}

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

  const fetchState = useCallback(async (signal?: AbortSignal): Promise<State> => {
    const res = await adminFetch(apiUrl("/admin/settings/whatsapp"), { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as State;
  }, []);

  const fetchUsage = useCallback(async (signal?: AbortSignal): Promise<UsageRow[] | null> => {
    const res = await adminFetch(apiUrl("/admin/settings/whatsapp/usage"), { signal });
    if (!res.ok) return null;
    const body = (await res.json()) as { rows?: UsageRow[] };
    return Array.isArray(body.rows) ? body.rows : [];
  }, []);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    const [nextState, nextUsage] = await Promise.all([fetchState(signal), fetchUsage(signal)]);
    if (signal?.aborted) return;
    setState(nextState);
    if (nextState.configured) {
      setQrBase64(null);
      setQrExpired(false);
    }
    if (nextUsage) setUsage(nextUsage);
  }, [fetchState, fetchUsage]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal).catch(() => {
      if (!controller.signal.aborted) {
        setMessage({ text: tRef.current("Admin.Settings.networkError"), error: true });
      }
    });
    return () => { controller.abort(); };
  }, [loadAll]);

  useEffect(() => {
    if (!qrBase64) return;
    let active = true;
    let inFlight = false;
    const controller = new AbortController();

    const poll = setInterval(() => {
      if (inFlight || !active) return;
      inFlight = true;
      void fetchState(controller.signal).then((next) => {
        if (!active) return;
        setState(next);
        if (next.configured && next.status === "connected") {
          setQrBase64(null);
          setQrExpired(false);
          setMessage({ text: tRef.current("Admin.Settings.whatsappSaved"), error: false });
          void fetchUsage(controller.signal).then((rows) => {
            if (active && rows) setUsage(rows);
          }).catch(() => {});
        }
      }).catch(() => {}).finally(() => { inFlight = false; });
    }, POLL_INTERVAL_MS);

    const timeout = setTimeout(() => {
      if (!active) return;
      clearInterval(poll);
      controller.abort();
      setQrBase64(null);
      setQrExpired(true);
    }, QR_TIMEOUT_MS);

    return () => {
      active = false;
      clearInterval(poll);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [qrBase64, qrAttempt, fetchState, fetchUsage]);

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
          : body.error === "evolution_not_configured" || body.error === "evolution_unavailable"
            ? "Admin.Settings.whatsappUnavailable"
            : "Admin.Settings.saveFailed";
        setMessage({ text: t(key), error: true });
        return;
      }
      if (body.status === "connected") {
        setQrBase64(null);
        await loadAll();
        setMessage({ text: t("Admin.Settings.whatsappSaved"), error: false });
      } else if (safePngDataUrl(body.qr_base64 ?? null)) {
        setQrBase64(body.qr_base64!);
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
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage({
          text: t(body.error === "evolution_unavailable" ? "Admin.Settings.whatsappUnavailable" : "Admin.Settings.saveFailed"),
          error: true,
        });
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

  const qrSrc = safePngDataUrl(qrBase64);
  const showDisconnectedBanner = Boolean(state && !state.configured && (state.status === "disconnected" || state.status === "error"));

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-4" aria-labelledby={titleId}>
      <h2 id={titleId} className="text-base font-semibold tracking-[-0.01em] text-foreground">
        {t("Admin.Settings.whatsappTitle")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("Admin.Settings.whatsappHint")}</p>

      {showDisconnectedBanner && (
        <Notice tone="warning" role={undefined} title={t("Admin.Settings.whatsappDisconnectedTitle")}>
          {state!.platform_fallback
            ? t("Admin.Settings.whatsappDisconnectedFallback")
            : t("Admin.Settings.whatsappDisconnectedNoFallback")}
        </Notice>
      )}

      {!state ? null : state.configured ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={state.status === "error" ? "warning" : "success"} dot>
              {t("Admin.Settings.whatsappConnected")}
            </Badge>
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
            data-ph-block=""
            data-rr-block=""
            data-sentry-block=""
            className="ph-no-capture size-56 rounded-xl border border-border bg-white p-2 object-contain"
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
          {!showDisconnectedBanner && (
            <p className="text-sm font-medium text-foreground">
              {state.status === "connecting"
                ? t("Admin.Settings.whatsappConnecting")
                : state.platform_fallback
                  ? t("Admin.Settings.whatsappPlatformFallback")
                  : t("Admin.Settings.whatsappNotConnected")}
            </p>
          )}
          {state.evolution_enabled ? (
            <Button type="button" disabled={busy} onClick={connect}>
              {busy ? t("Admin.Settings.whatsappConnecting") : t("Admin.Settings.whatsappConnect")}
            </Button>
          ) : (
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
