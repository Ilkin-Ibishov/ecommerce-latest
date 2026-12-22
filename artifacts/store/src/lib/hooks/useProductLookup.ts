import { useCallback, useEffect, useRef, useState } from "react";
import type { CounterLookupItem } from "@workspace/api-client-react";
import { lookupProducts, type LookupAnswer } from "@/lib/product-lookup";

const PAUSE_MS = 200;
const MIN_LETTERS = 2;

export type LookupMiss = { kind: "notFound" | "failed"; text: string };

interface LookupState {
  /** The matches, and the text they answer: the older ones stay until the answer to the newest text. */
  items: CounterLookupItem[];
  forText: string;
  searching: boolean;
  miss: LookupMiss | null;
}
const IDLE: LookupState = { items: [], forText: "", searching: false, miss: null };

/**
 * Product matches while a person types. Every search box of the admin uses this one, so they all wait, find and fail
 * the same way. An answer to an older text, or one that comes after `clear`, is dropped.
 */
export function useProductLookup(enabled = true) {
  const [state, setState] = useState(IDLE);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seq = useRef(0);

  /** Nothing that was asked or waits to be asked before this moment may answer any more. */
  const drop = useCallback(() => {
    clearTimeout(timer.current);
    return ++seq.current;
  }, []);
  useEffect(() => () => void drop(), [drop]);

  const clear = useCallback(() => {
    drop();
    setState(IDLE);
  }, [drop]);

  /** Asks at once. Null when a newer text or a clear has made the answer useless, or when the request failed. */
  const ask = useCallback(async (text: string): Promise<LookupAnswer | null> => {
    const mine = drop();
    setState((s) => ({ ...s, searching: true, miss: null }));
    let answer: LookupAnswer | null = null;
    try {
      answer = await lookupProducts({ q: text });
    } catch {
      // answer stays null: a failed search
    }
    if (mine !== seq.current) return null;
    const items = answer?.items ?? [];
    setState({ items, forText: text, searching: false, miss: items.length ? null : { kind: answer ? "notFound" : "failed", text } });
    return answer;
  }, [drop]);

  /** Asks after a short pause in the typing. */
  const type = useCallback((raw: string) => {
    const text = raw.trim();
    if (!enabled || text.length < MIN_LETTERS) {
      clear();
      return;
    }
    drop();
    setState((s) => ({ ...s, searching: true, miss: null }));
    timer.current = setTimeout(() => void ask(text), PAUSE_MS);
  }, [enabled, ask, clear, drop]);

  return { ...state, type, ask, clear };
}
