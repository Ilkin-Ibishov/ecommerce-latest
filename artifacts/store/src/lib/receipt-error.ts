import type { TranslationKey } from "@/lib/i18n/messages";

// Database codes a goods receipt can answer with (ST_ERROR_MAP in the API's db-error.ts).
const CODES: Record<string, TranslationKey> = {
  ST003: "Admin.Receipts.notDraft",
  ST004: "Admin.Receipts.noLinesToPost",
  ST005: "Admin.Receipts.costMissingToPost",
  ST006: "Admin.Receipts.notPosted",
  ST008: "Admin.Receipts.reverseShort",
  ST063: "Admin.Receipts.reverseGoodsMovedOut",
};

/** What a person reads when a receipt request fails. The server's own text is a code or English, so it never shows. */
export function receiptErrorKey(err: unknown, otherwise: TranslationKey = "Admin.Receipts.actionFailed"): TranslationKey {
  const { code, status, message } = (err ?? {}) as { code?: unknown; status?: unknown; message?: unknown };
  if (typeof code === "string" && CODES[code]) return CODES[code];
  if (status === 403) return "Admin.Counter.notAllowed";
  // The receipt routes refuse a change of a confirmed receipt with a sentence and no code; 404 when it was just confirmed.
  if ((status === 400 || status === 404) && typeof message === "string" && /\bdraft\b/i.test(message)) return "Admin.Receipts.notDraft";
  if (status === 404) return "Admin.Receipts.notFound";
  return otherwise;
}

export interface ReceiptShortItem {
  variant_id?: string;
  title?: string;
  needed?: number;
  available?: number;
}

/** Formats a receipt error for display, listing short items when ST008 includes them (§3). */
export function receiptErrorText(
  t: (key: string) => string,
  err: unknown,
  otherwise: TranslationKey = "Admin.Receipts.actionFailed",
): string {
  const base = t(receiptErrorKey(err, otherwise));
  const { code, body } = (err ?? {}) as { code?: unknown; body?: unknown };
  if (code !== "ST008" || !body || typeof body !== "object") return base;
  const items = (body as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length === 0) return base;
  const lines = (items as ReceiptShortItem[]).map((i) =>
    t("Admin.Receipts.reverseShortLine")
      .replace("{title}", String(i.title ?? ""))
      .replace("{needed}", String(i.needed ?? ""))
      .replace("{available}", String(i.available ?? "")),
  );
  return `${base} ${lines.join("; ")}.`;
}
