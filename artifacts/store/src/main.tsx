import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import {
  handleVitePreloadError,
  initSentry,
  isReactErrorHandled,
  reportReactError,
  tryHandleChunkError,
} from "@/lib/sentry";
import { initPostHog } from "@/lib/posthog";
import { createClient, isSupabaseConfigured, storeAuthStorageKey } from "@/lib/supabase/client";
import { guardStoredSession } from "@/lib/supabase/session-guard";

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", handleVitePreloadError);
}

void initSentry();
void initPostHog();

// A stored sign-in that never finishes loading would leave every page waiting (storefront and admin alike).
if (typeof window !== "undefined" && isSupabaseConfigured()) {
  // Reading window.localStorage throws where the browser blocks storage; the guard then works without it.
  const storage = (pick: () => Storage): Storage | undefined => {
    try { return pick(); } catch { return undefined; }
  };
  void guardStoredSession({
    getSession: () => createClient().auth.getSession(),
    authKey: storeAuthStorageKey(),
    doc: document,
    local: storage(() => window.localStorage),
    flags: storage(() => window.sessionStorage),
    reload: () => window.location.reload(),
    report: reportReactError,
  });
}

createRoot(document.getElementById("root")!, {
  onUncaughtError: (error) => {
    if (tryHandleChunkError(error)) return;
    console.error(error);
    reportReactError(error);
  },
  onCaughtError: (error) => {
    if (isReactErrorHandled(error) || tryHandleChunkError(error)) return;
    reportReactError(error);
  },
  onRecoverableError: (error) => {
    if (!isReactErrorHandled(error)) reportReactError(error);
  },
}).render(<App />);
