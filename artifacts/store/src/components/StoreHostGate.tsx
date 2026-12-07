import { apiFetch } from "@/lib/api-client";
import { useEffect, useState, type ReactNode } from "react";
import { classifyHost } from "@/lib/host-store";
import { setStoreId } from "@/lib/store-context";

type State = "loading" | "active" | "not-found" | "coming-soon" | "error";

async function resolve(hostname: string): Promise<State> {
  const res = await apiFetch(`/public/store-by-host?host=${encodeURIComponent(hostname)}`);
  if (res.status === 404) return "not-found";
  if (!res.ok) return "error";
  const body = (await res.json()) as { id?: string; status?: string };
  setStoreId(body.id);
  return body.status === "active" ? "active" : "coming-soon";
}

const MESSAGES: Record<Exclude<State, "loading" | "active">, { title: string; text: string }> = {
  "not-found": { title: "Mağaza tapılmadı / Магазин не найден", text: "Bu ünvanda mağaza yoxdur. / По этому адресу магазина нет." },
  "coming-soon": { title: "Tezliklə açılır / Скоро открытие", text: "Bu mağaza hazırlanır. / Этот магазин готовится к открытию." },
  error: { title: "Xəta / Ошибка", text: "Bir az sonra yenidən yoxlayın. / Попробуйте позже." },
};

/** Gate for store subdomains. The platform host and local hosts render children unchanged. */
export function StoreHostGate({ children }: { children: ReactNode }) {
  const host = classifyHost(window.location.hostname);
  const [state, setState] = useState<State>(host.kind === "platform" ? "active" : "loading");

  useEffect(() => {
    if (host.kind === "platform") return;
    resolve(host.hostname).then(setState, () => setState("error"));
  }, [host.kind === "store" ? host.hostname : ""]);

  if (state === "loading") return null;
  if (state === "active") return <>{children}</>;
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
