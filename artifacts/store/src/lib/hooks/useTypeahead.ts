import { useCallback, useEffect, useRef, useState } from "react";

export type LookupMiss = { kind: "notFound" | "failed"; text: string };

export interface TypeaheadOptions {
  /** False keeps the box quiet: typing clears it. */
  enabled?: boolean;
  /** The shortest trimmed text that is searched. */
  minLetters?: number;
  /** A box with its own rule for what is worth searching (e.g. three digits of a phone); replaces `minLetters`. */
  ready?: (text: string) => boolean;
  /** How long typing must pause before the search is sent. */
  pauseMs?: number;
}

interface TypeaheadState<T> {
  /** The matches, and the text they answer: the older ones stay until the answer to the newest text. */
  items: T[];
  forText: string;
  searching: boolean;
  miss: LookupMiss | null;
}
const IDLE: TypeaheadState<never> = { items: [], forText: "", searching: false, miss: null };

/**
 * Matches while a person types, for any admin search box: it waits for a pause, asks, and drops an answer to an older
 * text or one that comes after `clear`. A failed request is a "failed" miss, never "nothing found".
 * `search`, `itemsOf` and `ready` must keep their identity between renders (module-level functions).
 */
export function useTypeahead<A, T>(
  search: (text: string) => Promise<A>,
  itemsOf: (answer: A) => T[],
  { enabled = true, minLetters = 2, ready, pauseMs = 200 }: TypeaheadOptions = {},
) {
  const [state, setState] = useState<TypeaheadState<T>>(IDLE);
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
  const ask = useCallback(async (text: string): Promise<A | null> => {
    const mine = drop();
    setState((s) => ({ ...s, searching: true, miss: null }));
    let answer: A | null = null;
    try {
      answer = await search(text);
    } catch {
      // answer stays null: a failed search
    }
    if (mine !== seq.current) return null;
    const items = answer === null ? [] : itemsOf(answer);
    setState({ items, forText: text, searching: false, miss: items.length ? null : { kind: answer !== null ? "notFound" : "failed", text } });
    return answer;
  }, [drop, search, itemsOf]);

  /** Asks after a short pause in the typing. */
  const type = useCallback((raw: string) => {
    const text = raw.trim();
    if (!enabled || !(ready ? ready(text) : text.length >= minLetters)) {
      clear();
      return;
    }
    drop();
    setState((s) => ({ ...s, searching: true, miss: null }));
    timer.current = setTimeout(() => void ask(text), pauseMs);
  }, [enabled, minLetters, ready, pauseMs, ask, clear, drop]);

  return { ...state, type, ask, clear };
}
