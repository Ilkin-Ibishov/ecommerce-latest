import { apiFetch } from "@/lib/api-client";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { classifyHost, isOwnDomainHost, pairTarget } from "@/lib/host-store";
import { setCanonicalOrigin, setStoreId } from "@/lib/store-context";
import { syncPostHogStore } from "@/lib/posthog";

type State = "loading" | "active" | "paused" | "not-found" | "coming-soon" | "error";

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

async function resolve(hostname: string): Promise<State> {
  const res = await apiFetch(`/public/store-by-host?host=${encodeURIComponent(hostname)}`);
  if (res.status === 404) return "not-found";
  if (!res.ok) return "error";
  const body = (await res.json()) as BootstrapStore;
  return applyStorePayload(body);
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
  error: { title: "Xəta / Ошибка", text: "Bir az sonra yenidən yoxlayın. / Попробуйте позже." },
};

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

  useEffect(() => {
    if (host.kind === "platform") return;
    if (readEdgeBootstrap(host.hostname)) return;
    const p = prefetchedPromise && prefetchedHost === host.hostname ? prefetchedPromise : resolve(host.hostname);
    p.then(setState, () => setState("error"));
  }, [host.kind === "store" ? host.hostname : ""]);

  const [path] = useLocation();
  if (state === "loading") return null;
  if (state === "active" || (state === "paused" && OPEN_WHEN_PAUSED.test(path))) return <>{children}</>;
  const m = MESSAGES[state];
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <div>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{m.title}</h1>
        <p style={{ margin: 0, color: "#666" }}>{m.text}</p>
      </div>
    </main>
  );
}
