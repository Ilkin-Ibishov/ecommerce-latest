// What Enter and an answered lookup mean on a receipt. Pure: no React, no requests.
export type ListState<T> = { forText: string; items: T[]; active: number };
export type EnterAction<T> =
  | { kind: "none" }
  | { kind: "add"; item: T }
  | { kind: "highlight"; index: number }
  | { kind: "queue"; code: string }
  | { kind: "lookup"; text: string };

/** Digits only, 6 or more: a scanned or typed barcode. Such a code never waits for the one before it. */
export const isScanCode = (text: string): boolean => /^\d{6,}$/.test(text.trim());

/** One result is ready for Enter; several wait for an arrow key or a click. */
export const listFor = <T>(forText: string, items: T[]): ListState<T> => ({
  forText: forText.trim(), items, active: items.length === 1 ? 0 : -1,
});

export function enterAction<T>(text: string, list: ListState<T> | null): EnterAction<T> {
  const t = text.trim();
  if (!t) return { kind: "none" };
  // A list that belongs to an older text never decides.
  if (list && list.forText === t && list.items.length > 0) {
    const item = list.items[list.active];
    return item === undefined ? { kind: "highlight", index: 0 } : { kind: "add", item };
  }
  return isScanCode(t) ? { kind: "queue", code: t } : { kind: "lookup", text: t };
}

export type Answer<T> = { matched_by: string; items: T[] };
/** Only an exact barcode adds by itself. A name or SKU match, even a single one, is confirmed by the person. */
export function answerAction<T>(answer: Answer<T>): { kind: "add"; item: T } | { kind: "choose" } | { kind: "notFound" } {
  if (answer.items.length === 0) return { kind: "notFound" };
  return answer.matched_by === "barcode" && answer.items.length === 1
    ? { kind: "add", item: answer.items[0]! } : { kind: "choose" };
}

export function moveActive(active: number, step: 1 | -1, count: number): number {
  if (count === 0) return -1;
  if (active < 0) return step === 1 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, active + step));
}
