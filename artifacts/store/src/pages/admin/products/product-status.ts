import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";

/**
 * #658: a product is active (on the shop window), hidden (off the shop window, still sold at the till and in phone
 * orders) or archived (sold nowhere, history kept). One endpoint changes one or many: PATCH /admin/products/bulk-status.
 */
export type ProductStatus = "active" | "hidden" | "archived";

export interface StatusFailure { id: string; error: string; detail?: string | null }

export interface StatusResult {
  updated: string[];
  failed: StatusFailure[];
  /** Set when the request itself failed (network, validation), not one product. */
  error?: string;
}

export async function changeProductStatus(ids: string[], status: ProductStatus): Promise<StatusResult> {
  try {
    const res = await adminFetch(apiUrl("/admin/products/bulk-status"), {
      method: "PATCH",
      body: JSON.stringify({ ids, status }),
    });
    const data = await res.json().catch(() => ({}));
    const updated: string[] = Array.isArray(data.updated) ? data.updated : [];
    const failed: StatusFailure[] = Array.isArray(data.failed) ? data.failed : [];
    if (!res.ok && failed.length === 0) return { updated, failed, error: typeof data.error === "string" ? data.error : "error" };
    return { updated, failed };
  } catch {
    return { updated: [], failed: [], error: "network" };
  }
}

/** The message for products that could not change, one sentence per reason. */
export function statusFailureText(t: (key: string) => string, failed: StatusFailure[]): string {
  const byReason = new Map<string, StatusFailure[]>();
  for (const f of failed) byReason.set(f.error, [...(byReason.get(f.error) ?? []), f]);
  const lines: string[] = [];
  for (const [reason, list] of byReason) {
    if (reason === "product_in_gift_box") {
      const boxes = [...new Set(list.map((f) => f.detail).filter(Boolean))].join(", ");
      lines.push(t("Admin.Products.status.inGiftBox").replace("{boxes}", boxes));
    } else if (reason === "gift_box_batch_open") {
      lines.push(t("Admin.Products.status.batchOpen"));
    } else if (reason === "plan_limit_reached") {
      lines.push(t("Admin.Products.status.planLimit"));
    } else {
      lines.push(t("Admin.Products.status.notChanged").replace("{count}", String(list.length)));
    }
  }
  return lines.join(" ");
}
