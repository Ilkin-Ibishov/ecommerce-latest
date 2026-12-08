import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { initSentry, reportReactError } from "@/lib/sentry";

void initSentry();

createRoot(document.getElementById("root")!, {
  onUncaughtError: (error) => {
    console.error(error);
    reportReactError(error);
  },
  onCaughtError: (error) => reportReactError(error),
  onRecoverableError: (error) => reportReactError(error),
}).render(<App />);
