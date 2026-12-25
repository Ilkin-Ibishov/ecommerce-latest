import { apiFetch } from "@/lib/api-client";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { classifyHost, isOwnDomainHost, pairTarget } from "@/lib/host-store";
import { setCanonicalOrigin, setStoreId } from "@/lib/store-context";
import { syncPostHogStore } from "@/lib/posthog";
import { retryAfterMs } from "@/lib/rate-limit";

type State = "loading" | "active" | "paused" | "not-found" | "coming-soon" | "busy" | "error";

interface BootstrapStore {
  host?: string;
  id?: string;
  status?: string;
  paused?: boolean;
  primary_origin?: string;
}

declare global {
  interface Window {
    __SATIO_STORE__?: BootstrapStore;
  }
}

function applyStorePayload(body: BootstrapStore): State {
  setStoreId(body.id);
  syncPostHogStore(body.id);
  setCanonicalOrigin(body.primary_origin);
  if (body.status !== "active") return "coming-soon";
  return body.paused ? "paused" : "active";
}

function readEdgeBootstrap(hostname: string): State | null {
  if (typeof window === "undefined") return null;
  const boot = window.__SATIO_STORE__;
  if (!boot || typeof boot !== "object") return null;
  if (boot.host && boot.host.toLowerCase() !== hostname.toLowerCase()) return null;
  if (!boot.id) return null;
  return applyStorePayload(boot);
}

const DEFAULT_RETRY_MS = 15_000;
const AUTO_TRIES = 3;

interface ResolveResult {
  state: State;
  retryMs: number;
}

async function resolve(hostname: string): Promise<ResolveResult> {
  const res = await apiFetch(`/public/store-by-host?host=${encodeURIComponent(hostname)}`);
  if (res.status === 404) return { state: "not-found", retryMs: DEFAULT_RETRY_MS };
  if (res.status === 429) {
    return {
      state: "busy",
      retryMs: Math.min(Math.max(retryAfterMs(res, DEFAULT_RETRY_MS), 2_000), 60_000),
    };
  }
  if (!res.ok) return { state: "error", retryMs: DEFAULT_RETRY_MS };
  const body = (await res.json()) as BootstrapStore;
  return { state: applyStorePayload(body), retryMs: DEFAULT_RETRY_MS };
}

// An own domain is a pair, apex and www: the half that is not primary moves to the one that is (#415). The Worker
// already does this for "/"; this covers deep links, which the Worker does not see.
function moveToPrimaryHalf(target: string | null): void {
  if (!target) return;
  const to = new URL(window.location.href);
  to.hostname = target;
  window.location.replace(to.toString());
}
if (typeof window !== "undefined" && isOwnDomainHost(window.location.hostname)) {
  const here = window.location.hostname;
  const boot = window.__SATIO_STORE__;
  if (boot?.host?.toLowerCase() === here.toLowerCase() && boot.primary_origin) {
    moveToPrimaryHalf(pairTarget(here, boot));
  } else {
    apiFetch(`/public/store-by-host?host=${encodeURIComponent(here)}`)
      .then(async (res) => (res.status === 404 ? "missing" as const : res.ok ? ((await res.json()) as BootstrapStore) : null))
      .then((lookup) => moveToPrimaryHalf(pairTarget(here, lookup)), () => {});
  }
}

// Kick off store host resolution immediately at module load time so it runs in parallel with React mount
const initialHost = typeof window !== "undefined" ? classifyHost(window.location.hostname) : null;
const prefetchedHost = initialHost?.kind === "store" ? initialHost.hostname : null;
const edgeInitialState = prefetchedHost ? readEdgeBootstrap(prefetchedHost) : null;
const prefetchedPromise = prefetchedHost && !edgeInitialState ? resolve(prefetchedHost) : null;

const MESSAGES: Record<Exclude<State, "loading" | "active">, { title: string; text: string }> = {
  "not-found": { title: "Mağaza tapılmadı / Магазин не найден", text: "Bu ünvanda mağaza yoxdur. / По этому адресу магазина нет." },
  paused: { title: "Mağaza müvəqqəti bağlıdır / Магазин временно закрыт", text: "Bir az sonra yenidən baxın. / Загляните чуть позже." },
  "coming-soon": { title: "Tezliklə açılır / Скоро открытие", text: "Bu mağaza hazırlanır. / Этот магазин готовится к открытию." },
  busy: {
    title: "Bir az gözləyin / Подождите немного",
    text: "Hazırda sorğu çoxdur, səhifə özü yenidən açılacaq. / Сейчас много запросов, страница откроется сама.",
  },
  error: { title: "Xəta / Ошибка", text: "Bir az sonra yenidən yoxlayın. / Попробуйте позже." },
};
const RELOAD_LABEL = "Yenidən yüklə / Обновить";

/**
 * A paused store (S15, docs/rules/07-plans-and-trial.md) keeps its admin, order tracking and policy pages open;
 * every other storefront page shows "temporarily closed". New orders are refused by the API too (503).
 */
export const OPEN_WHEN_PAUSED = /^\/(admin(\/|$)|[a-z]{2}\/(orders|policies|page)\/)/;

/** Gate for store subdomains. The platform host and local hosts render children unchanged. */
export function StoreHostGate({ children }: { children: ReactNode }) {
  const host = classifyHost(window.location.hostname);
  const [state, setState] = useState<State>(() => {
    if (host.kind === "platform") return "active";
    return readEdgeBootstrap(host.hostname) ?? "loading";
  });
  const [retryMs, setRetryMs] = useState(DEFAULT_RETRY_MS);

  useEffect(() => {
    if (host.kind === "platform") return;
    if (readEdgeBootstrap(host.hostname)) return;
    let cancelled = false;
    const p = prefetchedPromise && prefetchedHost === host.hostname ? prefetchedPromise : resolve(host.hostname);
    p.then(
      (result) => {
        if (cancelled) return;
        setRetryMs(result.retryMs);
        setState(result.state);
      },
      () => {
        if (cancelled) return;
        setRetryMs(DEFAULT_RETRY_MS);
        setState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [host.kind === "store" ? host.hostname : ""]);

  // #702: after "busy" or "error" the gate asks again by itself a few times, so a short rate-limit hit heals alone.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (host.kind === "platform" || (state !== "busy" && state !== "error") || tries >= AUTO_TRIES) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      resolve(host.hostname).then(
        (result) => {
          if (cancelled) return;
          setRetryMs(result.retryMs);
          setState(result.state);
          setTries((n) => n + 1);
        },
        () => {
          if (cancelled) return;
          setRetryMs(DEFAULT_RETRY_MS);
          setState("error");
          setTries((n) => n + 1);
        },
      );
    }, retryMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [host.kind === "store" ? host.hostname : "", state, tries, retryMs]);

  const [path] = useLocation();
  if (state === "loading") return null;
  if (state === "active" || (state === "paused" && OPEN_WHEN_PAUSED.test(path))) return <>{children}</>;
  const m = MESSAGES[state];
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <div>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{m.title}</h1>
        <p style={{ margin: 0, color: "#666" }}>{m.text}</p>
        {state === "busy" || state === "error" ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ marginTop: 16, padding: "10px 18px", borderRadius: 8, border: "1px solid #D3D5DA", background: "#fff", color: "#111318", fontSize: 15, cursor: "pointer" }}
          >
            {RELOAD_LABEL}
          </button>
        ) : null}
      </div>
    </main>
  );
}
