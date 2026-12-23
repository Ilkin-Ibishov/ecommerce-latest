import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toScanMatches } from "@/lib/barcode-scan";
import { lookupProducts } from "@/lib/product-lookup";
import { answerAction, type Answer } from "@/lib/receipt-entry";
import { createEntryQueue } from "@/lib/receipt-entry-queue";
import { productFromScan, type EntryProduct, type FailedEntry, type GrownLine, type LineEntry, type SavedLine } from "./types";

/** Null when the line was not saved. */
export type AddLine = (
  variantId: string, quantity: number, unitCost: number | undefined, sortOrder: number, entryId: string,
) => Promise<SavedLine | null>;

interface Params {
  canLookup: boolean;
  /** Where the next line stands on the receipt. */
  nextSortOrder: number;
  onAddLine: AddLine;
  onRefresh: () => Promise<unknown>;
  onPendingChange: (count: number) => void;
}

/** Without the till's right only the barcode route answers, and it says 404 for a code it does not know. */
async function scanOnly(code: string): Promise<Answer<EntryProduct>> {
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
  /** The last saved line, when it joined one that was there. */
  const [grown, setGrown] = useState<GrownLine | null>(null);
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
        const action = answerAction<EntryProduct>(await (latest.current.canLookup ? lookupProducts({ q: entry.name }) : scanOnly(entry.name)));
        if (action.kind === "notFound") return fail("notFound");
        if (action.kind === "choose") return fail("needsChoice");
        product = action.item;
      }
      const quantity = entry.quantity * (product.pack_quantity || 1);
      const saved = await latest.current.onAddLine(product.variant_id, quantity, entry.unitCost, entry.sortOrder, entry.entryId);
      if (!saved) return fail("failed");
      setGrown(saved.previous_quantity == null || saved.quantity == null ? null : {
        name: product.title, from: saved.previous_quantity, to: saved.quantity, unitCost: saved.unit_cost ?? null,
      });
      return true;
    } catch {
      return fail("failed");
    }
  };
  const [queue] = useState(() => createEntryQueue<LineEntry>(run, async () => { await latest.current.onRefresh(); }, (count) => {
    setPending(count);
    latest.current.onPendingChange(count);
  }));

  const add = useCallback((what: EntryProduct | string, quantity: number, unitCost: number | undefined) => {
    lastSortOrder.current = Math.max(latest.current.nextSortOrder, lastSortOrder.current + 1);
    const product = typeof what === "string" ? null : what;
    queue.push({
      key: ++lastKey.current, entryId: crypto.randomUUID(), name: typeof what === "string" ? what : what.title, product, quantity, unitCost,
      sortOrder: lastSortOrder.current,
    });
  }, [queue]);

  const remove = useCallback((entry: FailedEntry) => setFailed((all) => all.filter((e) => e.key !== entry.key)), []);
  const retry = useCallback(({ reason: _reason, ...entry }: FailedEntry) => {
    setFailed((all) => all.filter((e) => e.key !== entry.key));
    queue.push(entry);
  }, [queue]);

  /** A code that was not found is a product now: its line goes on, in its own place, with the numbers just agreed. */
  const resolve = useCallback(({ reason: _reason, ...entry }: FailedEntry, product: EntryProduct, quantity: number, unitCost: number) => {
    setFailed((all) => all.filter((e) => e.key !== entry.key));
    queue.push({ ...entry, name: product.title, product, quantity, unitCost });
  }, [queue]);

  const forgetGrown = useCallback(() => setGrown(null), []);

  return { pending, failed, grown, add, remove, retry, resolve, forgetGrown };
}
