import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toScanMatches } from "@/lib/barcode-scan";
import { answerAction } from "@/lib/receipt-entry";
import { createEntryQueue } from "@/lib/receipt-entry-queue";
import { lookupProducts, type LookupAnswer } from "./useReceiptLookup";
import { productFromScan, type EntryProduct, type FailedEntry, type LineEntry } from "./types";

export type AddLine = (variantId: string, quantity: number, unitCost: number | undefined, sortOrder: number) => Promise<boolean>;

interface Params {
  canLookup: boolean;
  /** Where the next line stands on the receipt. */
  nextSortOrder: number;
  onAddLine: AddLine;
  onRefresh: () => Promise<void>;
  onPendingChange: (count: number) => void;
}

/** Without the till's right only the barcode route answers, and it says 404 for a code it does not know. */
async function scanOnly(code: string): Promise<LookupAnswer> {
  try {
    const items = toScanMatches(await adminJson(apiUrl(`/inventory/scan/${encodeURIComponent(code)}`))).map(productFromScan);
    return { matched_by: "barcode", items };
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 404) return { matched_by: "barcode", items: [] };
    throw err;
  }
}

/** Lines on their way to the receipt: saved one at a time in the order they were entered; what fails is kept. */
export function useReceiptEntries(params: Params) {
  const latest = useRef(params);
  useEffect(() => { latest.current = params; });
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState<FailedEntry[]>([]);
  const lastKey = useRef(0);
  const lastSortOrder = useRef(-1);

  const run = async (entry: LineEntry): Promise<boolean> => {
    const fail = (reason: FailedEntry["reason"]) => {
      setFailed((all) => [...all, { ...entry, reason }]);
      return false;
    };
    try {
      let product = entry.product;
      if (!product) {
        const action = answerAction(await (latest.current.canLookup ? lookupProducts(entry.name) : scanOnly(entry.name)));
        if (action.kind === "notFound") return fail("notFound");
        if (action.kind === "choose") return fail("needsChoice");
        product = action.item;
      }
      const quantity = entry.quantity * (product.pack_quantity || 1);
      return (await latest.current.onAddLine(product.variant_id, quantity, entry.unitCost, entry.sortOrder)) || fail("failed");
    } catch {
      return fail("failed");
    }
  };
  const [queue] = useState(() => createEntryQueue<LineEntry>(run, () => latest.current.onRefresh(), (count) => {
    setPending(count);
    latest.current.onPendingChange(count);
  }));

  const add = useCallback((what: EntryProduct | string, quantity: number, unitCost: number | undefined) => {
    lastSortOrder.current = Math.max(latest.current.nextSortOrder, lastSortOrder.current + 1);
    const product = typeof what === "string" ? null : what;
    queue.push({
      key: ++lastKey.current, name: typeof what === "string" ? what : what.title, product, quantity, unitCost,
      sortOrder: lastSortOrder.current,
    });
  }, [queue]);

  const remove = useCallback((entry: FailedEntry) => setFailed((all) => all.filter((e) => e.key !== entry.key)), []);
  const retry = useCallback(({ reason: _reason, ...entry }: FailedEntry) => {
    setFailed((all) => all.filter((e) => e.key !== entry.key));
    queue.push(entry);
  }, [queue]);

  return { pending, failed, add, remove, retry };
}
