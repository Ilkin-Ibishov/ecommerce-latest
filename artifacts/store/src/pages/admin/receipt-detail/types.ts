import type { ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";

export interface ReceiptLink {
  id: string;
  receipt_number: string;
}

export interface ReceiptDetailResponse {
  id: string;
  receipt_number: string;
  supplier_id: string | null;
  supplier_name: string | null;
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  status: "draft" | "posted" | "reversed";
  transaction_id: string | null;
  total_quantity: number;
  total_cost?: number | null;
  additional_costs?: number | null;
  /** Who confirmed the receipt and when; absent on a draft and from an older API. */
  posted_by_name?: string | null;
  posted_at?: string | null;
  /** A reversed receipt only; the four are absent from an older API. */
  reversal_reason?: string | null;
  reversed_at?: string | null;
  reversed_by_name?: string | null;
  /** What was made from this reversed receipt; null when nothing was yet. */
  copy?: ReceiptLink | null;
  /** The reversed receipt this one was made from. */
  copied_from?: ReceiptLink | null;
  lines: ReceiptLineItem[];
  created_at: string;
  updated_at: string;
}
