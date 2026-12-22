import { useCallback, useEffect, useRef, useState } from "react";
import type { CounterLookupResult } from "@workspace/api-client-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { listFor, moveActive, type ListState } from "@/lib/receipt-entry";
import type { EntryProduct } from "./types";

/** The same pause as the till's search box. */
const PAUSE_MS = 200;
const MIN_LETTERS = 2;

export type LookupAnswer = { matched_by: string; items: EntryProduct[] };

/** One request answers an exact barcode, else a part of a SKU or a name (`matched_by` says which). */
export async function lookupProducts(text: string): Promise<LookupAnswer> {
  const res = await adminJson<CounterLookupResult>(apiUrl(`/admin/counter/lookup?q=${encodeURIComponent(text)}`));
  return { matched_by: res?.matched_by ?? "search", items: res?.items ?? [] };
}

export type LookupMiss = { kind: "notFound" | "failed"; text: string };

/** The list under the search box: asked while typing, or at once by Enter. An answer to an older text is dropped. */
export function useReceiptLookup(enabled: boolean) {
  const [list, setList] = useState<ListState<EntryProduct> | null>(null);
  const [searching, setSearching] = useState(false);
  const [miss, setMiss] = useState<LookupMiss | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seq = useRef(0);
  useEffect(() => () => {
    clearTimeout(timer.current);
    seq.current++;
  }, []);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    seq.current++;
    setSearching(false);
    setMiss(null);
    setList(null);
  }, []);

  /** Null when a newer text or a clear has made the answer useless, or when the request failed. */
  const ask = useCallback(async (text: string): Promise<LookupAnswer | null> => {
    clearTimeout(timer.current);
    const mine = ++seq.current;
    setMiss(null);
    setSearching(true);
    let answer: LookupAnswer | null = null;
    try {
      answer = await lookupProducts(text);
    } catch {
      // answer stays null: shown as a failed search below
    }
    if (mine !== seq.current) return null;
    setSearching(false);
    setList(answer?.items.length ? listFor(text, answer.items) : null);
    if (!answer?.items.length) setMiss({ kind: answer ? "notFound" : "failed", text });
    return answer;
  }, []);

  const type = useCallback((raw: string) => {
    const text = raw.trim();
    if (!enabled || text.length < MIN_LETTERS) {
      clear();
      return;
    }
    clearTimeout(timer.current);
    seq.current++;
    setMiss(null);
    setSearching(true);
    // The older matches stay in view, dimmed, but nothing of them is ready for Enter.
    setList((l) => (l && l.forText !== text ? { ...l, active: -1 } : l));
    timer.current = setTimeout(() => void ask(text), PAUSE_MS);
  }, [enabled, ask, clear]);

  const highlight = useCallback((index: number) => setList((l) => (l ? { ...l, active: index } : l)), []);
  const move = useCallback(
    (step: 1 | -1) => setList((l) => (l ? { ...l, active: moveActive(l.active, step, l.items.length) } : l)), []);

  return { list, searching, miss, ask, type, clear, highlight, move };
}
