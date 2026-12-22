/** Runs entries one at a time in the order they came; refreshes when the line empties, and at every 5th entry. */
export function createEntryQueue<E>(run: (entry: E) => Promise<boolean>, refresh: () => Promise<void>, onSize: (n: number) => void) {
  const waiting: E[] = [];
  let busy = false;
  let sinceRefresh = 0;
  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      while (waiting.length > 0) {
        if (await run(waiting[0]!)) sinceRefresh++;
        waiting.shift();
        if (sinceRefresh > 0 && (waiting.length === 0 || sinceRefresh >= 5)) {
          sinceRefresh = 0;
          await refresh();
        }
        onSize(waiting.length);
      }
    } finally {
      busy = false;
    }
  };
  return { push(entry: E) { waiting.push(entry); onSize(waiting.length); void pump(); } };
}
