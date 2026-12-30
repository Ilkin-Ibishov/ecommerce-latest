import { useState } from "react";
import type { CartLine } from "./types";
import type { TillPayment } from "./useTillPayment";

/** What an emptied receipt forgets besides its lines. */
interface ForgottenSale {
  discount: string;
  tendered: string;
  payment: Pick<TillPayment, "choice" | "split" | "customer">;
}

/**
 * A line just taken off the receipt, with where it stood. `sale` is set only when the removal emptied the receipt:
 * with other lines left the seller still sees and edits those values, so putting the line back must not touch them.
 */
interface RemovedLine {
  line: CartLine;
  index: number;
  sale: ForgottenSale | null;
}

// "Geri qaytar" after a line is removed (TILL-1): one step, offered until the receipt changes again.
export function useRemovedLine() {
  const [removed, setRemoved] = useState<RemovedLine | null>(null);
  return {
    removed,
    remember: (lines: CartLine[], key: string, sale: ForgottenSale) => {
      const index = lines.findIndex((l) => l.key === key);
      if (index >= 0) setRemoved({ line: lines[index], index, sale: lines.length === 1 ? sale : null });
    },
    forget: () => setRemoved(null),
  };
}

/** The receipt with the removed line back in its place. */
export const putBack = (lines: CartLine[], r: Pick<RemovedLine, "line" | "index">): CartLine[] =>
  [...lines.slice(0, r.index), r.line, ...lines.slice(r.index)];
