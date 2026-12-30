import { useState } from "react";
import type { CartLine } from "./types";

/** A line just taken off the receipt, with where it stood and the sale's amounts at that moment. */
interface RemovedLine {
  line: CartLine;
  index: number;
  discount: string;
  tendered: string;
}

// "Geri qaytar" after a line is removed (TILL-1): one step, offered until the receipt changes again.
export function useRemovedLine() {
  const [removed, setRemoved] = useState<RemovedLine | null>(null);
  return {
    removed,
    remember: (lines: CartLine[], key: string, discount: string, tendered: string) => {
      const index = lines.findIndex((l) => l.key === key);
      if (index >= 0) setRemoved({ line: lines[index], index, discount, tendered });
    },
    forget: () => setRemoved(null),
  };
}

/** The receipt with the removed line back in its place. */
export const putBack = (lines: CartLine[], r: Pick<RemovedLine, "line" | "index">): CartLine[] =>
  [...lines.slice(0, r.index), r.line, ...lines.slice(r.index)];
