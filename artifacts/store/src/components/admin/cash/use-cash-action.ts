import { useCallback, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cashErrorKey } from "./cash-api";

export interface CashMessage { tone: "success" | "warning" | "danger"; text: string }

/**
 * One write on the cash screens: the button stays disabled while it runs (no double send), and the outcome
 * is one message: what the caller says on success, or the database code's own explanation on failure.
 */
export function useCashAction() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<CashMessage | null>(null);
  const run = useCallback(async <T,>(call: () => Promise<T>, onDone: (result: T) => CashMessage | null) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await call();
      setMessage(onDone(result));
      return true;
    } catch (e) {
      setMessage({ tone: "danger", text: t(cashErrorKey(e)) });
      return false;
    } finally {
      setBusy(false);
    }
  }, [t]);
  return { busy, message, setMessage, run };
}
