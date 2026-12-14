/**
 * The count rules the review page shares with post_stocktake (S4 audit findings 5 and 6), so the page shows the
 * number that posting writes and asks for the owner where posting would refuse (ST009):
 * - zones compare as public.stocktake_zone_key (20261214150200) does;
 * - an item's snapshot is its latest by captured_at, then line created_at, then line id (20261214150500);
 * - an item with two or more lines moved between counts when a movement's created_at is strictly between its first
 *   and last captured_at. Times are compared to the microsecond, as Postgres does.
 */

/** Space, tab, line breaks and the no-break space: the class public.stocktake_zone_key collapses. */
const ZONE_SPACES = /[ \t\n\r\f\v ]+/g;

/** The form two zones are compared in: spaces collapsed and trimmed, Azerbaijani lower case; blank is no zone. */
export function stocktakeZoneKey(zone: string | null | undefined): string | null {
  const key = (zone ?? "").replace(ZONE_SPACES, " ").replace(/^ | $/g, "").toLocaleLowerCase("az");
  return key === "" ? null : key;
}

/** Two or more lines of an item need the owner when any two share a zone, or any has none (rules §3). */
export function zonesNeedOwner(lines: ReadonlyArray<{ location_note?: string | null }>): boolean {
  const keys = lines.map((l) => stocktakeZoneKey(l.location_note));
  return keys.some((k) => k === null) || new Set(keys).size !== keys.length;
}

/** Microseconds since the epoch of a timestamptz as PostgREST sends it (JS dates keep only milliseconds). */
export function timestampMicros(ts: string): number {
  const match = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(.*)$/.exec(ts);
  if (!match) return Date.parse(ts) * 1000;
  const [, head, fraction = "", zone] = match;
  const seconds = Date.parse(`${head}${zone || "Z"}`);
  return seconds * 1000 + Number(fraction.padEnd(6, "0").slice(0, 6));
}

export interface SnapshotLine {
  id: string;
  created_at: string;
  captured_at: string;
}

/** post_stocktake's snapshot of an item: ORDER BY captured_at DESC, line created_at DESC, line id DESC. */
export function latestSnapshotLine<T extends SnapshotLine>(lines: ReadonlyArray<T>): T | undefined {
  let best: T | undefined;
  for (const line of lines) {
    if (!best) {
      best = line;
      continue;
    }
    const byCapture = timestampMicros(line.captured_at) - timestampMicros(best.captured_at);
    const byCreated = timestampMicros(line.created_at) - timestampMicros(best.created_at);
    if (byCapture > 0 || (byCapture === 0 && (byCreated > 0 || (byCreated === 0 && line.id > best.id)))) best = line;
  }
  return best;
}

export interface CountWindow {
  start: string;
  end: string;
}

/** The first and last captured_at of an item's lines; null when they are all one time (one line). */
export function countWindow(lines: ReadonlyArray<{ captured_at: string }>): CountWindow | null {
  if (lines.length < 2) return null;
  let start = lines[0]!.captured_at;
  let end = start;
  for (const l of lines) {
    if (timestampMicros(l.captured_at) < timestampMicros(start)) start = l.captured_at;
    if (timestampMicros(l.captured_at) > timestampMicros(end)) end = l.captured_at;
  }
  return timestampMicros(start) < timestampMicros(end) ? { start, end } : null;
}

/** Whether any movement falls strictly inside the window (post_stocktake's "moved between counts", ST009). */
export function movedBetweenCounts(window: CountWindow | null, movements: ReadonlyArray<{ created_at: string }>): boolean {
  if (!window) return false;
  const start = timestampMicros(window.start);
  const end = timestampMicros(window.end);
  return movements.some((m) => {
    const at = timestampMicros(m.created_at);
    return at > start && at < end;
  });
}
