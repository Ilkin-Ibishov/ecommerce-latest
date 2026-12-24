import { useCallback, useRef, useState } from "react";
import type { Unfinished } from "@/lib/receipt-review";
import type { ReceiptDetailResponse } from "./types";

interface Params {
  seesCost: boolean;
  /** Reads the receipt again; null when that failed or a newer read took over. */
  fetchReceipt: () => Promise<ReceiptDetailResponse | null>;
  /** Waits for costs and quantities still being saved from the table; false when one was not saved. */
  waitForUpdates: () => Promise<boolean>;
}

/** Opens the confirm question only on what the server holds now, the number typed a moment ago included. */
export function useReceiptReview({ seesCost, fetchReceipt, waitForUpdates }: Params) {
  const [checking, setChecking] = useState(false);
  const [review, setReview] = useState<Unfinished | null>(null);
  // A ref: the page does not draw again at every key typed in the search box.
  const unfinished = useRef<Unfinished>({ text: "", failed: 0 });
  const onUnfinishedChange = useCallback((now: Unfinished) => { unfinished.current = now; }, []);

  const openReview = async () => {
    if (checking) return;
    setChecking(true);
    try {
      if (!(await waitForUpdates())) return;
      const now = await fetchReceipt();
      if (now?.status !== "draft" || now.lines.length === 0) return;
      if (seesCost && now.lines.some((l) => l.unit_cost == null)) return;
      setReview(unfinished.current);
    } finally {
      setChecking(false);
    }
  };

  return { checking, review, openReview, closeReview: () => setReview(null), onUnfinishedChange };
}
