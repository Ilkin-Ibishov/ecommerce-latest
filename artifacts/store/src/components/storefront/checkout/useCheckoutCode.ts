import { useCallback, useEffect, useRef, useState } from "react";
import { requestCodeDetailed, type RequestCodeResult } from "@/components/auth/login-flow";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import { isRecord, readStored, removeStored, writeStored } from "@/lib/safe-storage";

/** The server's own limits: a new code after 60 seconds, a code lives 5 minutes (api-server lib/otp.ts). */
export const CODE_COOLDOWN_MS = 60_000;
const CODE_TTL_MS = 5 * 60_000;
/** A code is offered again only while there is still time to type it. */
const CODE_REUSE_MS = 4 * 60_000;
const STEP_KEY = "checkout_code_step";

interface CodeStep {
  open: boolean;
  /** Canonical +994 number the code went to. */
  phone: string;
  /** When the code was sent; 0 while none was. */
  sentAt: number;
  /** False once the server refused the code for good (expired, too many tries, used). */
  usable: boolean;
}

const CLOSED: CodeStep = { open: false, phone: "", sentAt: 0, usable: false };

/** `open` and `usable` are read as false unless true, so only these two have to be there. */
const isStoredStep = (v: unknown): v is Partial<CodeStep> & Pick<CodeStep, "phone" | "sentAt"> =>
  isRecord(v) && typeof v.phone === "string" && typeof v.sentAt === "number";

function loadStep(): CodeStep {
  const saved = readStored(STEP_KEY, isStoredStep, "session");
  if (!saved) return CLOSED;
  const age = Date.now() - saved.sentAt;
  if (age < 0 || age >= CODE_TTL_MS) return CLOSED;
  return { open: saved.open === true, phone: saved.phone, sentAt: saved.sentAt, usable: saved.usable === true };
}

/**
 * The code step of checkout (#588): which number a code went to, when, and whether the step is open. It is kept in
 * sessionStorage so a page the phone reloads while the customer is in WhatsApp opens on the same step. Opening it again
 * for the same number uses the code already sent instead of sending another one.
 */
export function useCheckoutCode(onInvalidPhone: () => void) {
  const [step, setStep] = useState<CodeStep>(loadStep);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [problemPhone, setProblemPhone] = useState<string | null>(null);
  const request = useRef(0);

  useEffect(() => {
    if (step.phone && step.sentAt) writeStored(STEP_KEY, step, "session");
    else removeStored(STEP_KEY, "session");
  }, [step]);

  const send = useCallback(async (phone: string) => {
    const mine = ++request.current;
    setSending(true);
    setProblem(null);
    setProblemPhone(null);
    const result: RequestCodeResult = await requestCodeDetailed(phone).catch((): RequestCodeResult => ({ ok: false, key: "StoreBuy.states.networkError" }));
    if (mine !== request.current) return;
    setSending(false);
    if (result.ok) {
      setStep((s) => ({ ...s, sentAt: Date.now(), usable: true }));
      return;
    }
    if (result.key === "PasswordLogin.invalidPhone") {
      setStep(CLOSED);
      onInvalidPhone();
      return;
    }
    // "cooldown": this number got a code less than a minute ago, so there is one to type.
    if (result.key === "PasswordLogin.cooldown") {
      const elapsedMs = Math.max(0, CODE_COOLDOWN_MS - (result.retryAfter ?? 60) * 1000);
      setStep((s) => ({ ...s, sentAt: Date.now() - elapsedMs, usable: true }));
      return;
    }
    setProblem(result.key);
    setProblemPhone(result.shopPhone ?? null);
  }, [onInvalidPhone]);

  const start = (phone: string) => {
    if (step.phone === phone && step.usable && Date.now() - step.sentAt < CODE_REUSE_MS) {
      setProblem(null);
      setStep((s) => ({ ...s, open: true }));
      return;
    }
    setStep({ open: true, phone, sentAt: 0, usable: false });
    void send(phone);
  };

  const close = () => setStep((s) => ({ ...s, open: false }));

  const finish = () => {
    request.current += 1;
    setSending(false);
    setProblem(null);
    setStep(CLOSED);
  };

  return {
    ...step,
    sending,
    problem,
    problemPhone,
    start,
    resend: () => void send(step.phone),
    close,
    /** The server will not take this code any more: the next opening asks for a new one. */
    spend: () => setStep((s) => ({ ...s, usable: false })),
    finish,
  };
}

export type CheckoutCode = ReturnType<typeof useCheckoutCode>;
