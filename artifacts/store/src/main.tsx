import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import {
  initSentry,
  isReactErrorHandled,
  markReactErrorHandled,
  reportReactError,
  tryChunkReloadOnce,
  tryHandleChunkError,
} from "@/lib/sentry";

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    const payload = (event as unknown as { payload?: unknown }).payload ?? new Error("Vite preload error");
    if (tryChunkReloadOnce()) {
      markReactErrorHandled(payload);
      event.preventDefault();
    } else {
      reportReactError(payload);
    }
  });
}

void initSentry();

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
