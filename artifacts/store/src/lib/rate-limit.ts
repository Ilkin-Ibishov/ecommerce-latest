/**
 * #702: what a 429 from the API means here. The API answers `{ code: "rate_limited" }` with a `Retry-After`
 * header (seconds). A GET waits that long and tries once more when the wait is short; otherwise the caller
 * shows {@link rateLimitText}. The text lives here, not in the i18n dictionaries, because the API client
 * throws it outside React; it follows the page language that the I18nProvider writes to `<html lang>`.
 */
export const RATE_LIMIT_RETRY_MAX_MS = 10_000;

/** `Retry-After` in milliseconds, or `fallbackMs` when the header is missing or unreadable. */
export function retryAfterMs(res: Pick<Response, "headers">, fallbackMs = 3_000): number {
  const raw = res.headers?.get?.("retry-after");
  const seconds = raw == null || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : fallbackMs;
}

const TEXT: Record<"az" | "ru" | "en", string> = {
  az: "Hazırda sorğu çoxdur. Bir dəqiqə sonra yenidən yoxlayın.",
  ru: "Сейчас слишком много запросов. Попробуйте через минуту.",
  en: "Too many requests right now. Try again in a minute.",
};

export function rateLimitText(lang?: string): string {
  const raw = (lang ?? (typeof document !== "undefined" ? document.documentElement.lang : "")).slice(0, 2);
  return raw === "ru" || raw === "en" ? TEXT[raw] : TEXT.az;
}

/** Resolves `true` after `ms`, or `false` immediately if `signal` is (or becomes) aborted. */
export function sleep(ms: number, signal?: AbortSignal | null): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
