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
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { guardStoredSession } from "@/lib/supabase/session-guard";

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", handleVitePreloadError);
  const scheduleSentry = () => {
    void initSentry();
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(scheduleSentry, { timeout: 2000 });
  } else {
    setTimeout(scheduleSentry, 2000);
  }
}

void initPostHog();

// A Supabase client that never finishes starting would leave every page waiting (storefront and admin alike);
// after a few seconds the tab opens as a guest instead (lib/supabase/session-guard.ts).
if (typeof window !== "undefined" && isSupabaseConfigured()) {
  let flags: Storage | undefined;
  try { flags = window.sessionStorage; } catch { flags = undefined; }
  void guardStoredSession({
    getSession: () => createClient().auth.getSession(),
    flags,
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
