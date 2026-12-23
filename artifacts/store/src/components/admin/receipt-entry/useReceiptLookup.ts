import { useCallback, useState } from "react";
import { useProductLookup } from "@/lib/hooks/useProductLookup";
import { listFor, moveActive, type ListState } from "@/lib/receipt-entry";
import type { EntryProduct } from "./types";

/** The shared search with a highlighted row: Enter and the arrow keys choose from the list under the box. */
export function useReceiptLookup(enabled: boolean) {
  const { items, forText, searching, miss, type: typeText, ask, clear } = useProductLookup(enabled);
  /** The row a person moved to, or -1 once another text was typed. It counts only for the matches it was set on. */
  const [mark, setMark] = useState<{ items: EntryProduct[]; active: number } | null>(null);

  const found = items.length > 0 ? listFor<EntryProduct>(forText, items) : null;
  const list: ListState<EntryProduct> | null = found && mark?.items === items ? { ...found, active: mark.active } : found;

  const type = useCallback((raw: string) => {
    typeText(raw);
    // The older matches stay in view, dimmed, but nothing of them is ready for Enter.
    if (raw.trim() !== forText) setMark({ items, active: -1 });
  }, [typeText, forText, items]);

  const highlight = (index: number) => setMark({ items, active: index });
  const move = (step: 1 | -1) => { if (list) setMark({ items, active: moveActive(list.active, step, items.length) }); };

  return { list, searching, miss, ask, type, clear, highlight, move };
}
