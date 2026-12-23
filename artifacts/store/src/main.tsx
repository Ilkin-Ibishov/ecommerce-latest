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

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", handleVitePreloadError);
}

void initSentry();
void initPostHog();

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
