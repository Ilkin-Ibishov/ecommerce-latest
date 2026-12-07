import { Router } from "express";

export const router = Router();

export interface RawReservationRow {
  reservation_number?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  created_at?: string | null;
  status?: string;
  effective_status?: string;
  expires_at?: string | null;
  product_title?: string | null;
  variant_sku?: string | null;
  product_variants?: {
    sku?: string | null;
    products?: {
      product_translations?: Array<{ lang_code?: string; title?: string }>;
    } | null;
  } | null;
  [key: string]: unknown;
}

export function normalizeId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

export function mapReservationRow(r: RawReservationRow) {
  const effective_status =
    r.status === "active" && r.expires_at && new Date(r.expires_at) < new Date()
      ? "expired"
      : (r.effective_status ?? r.status);

  const translations = r.product_variants?.products?.product_translations ?? [];
  const translatedTitle =
    translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? null;

  return {
    ...r,
    effective_status,
    product_title: translatedTitle ?? r.product_title ?? null,
    variant_sku: r.product_variants?.sku ?? r.variant_sku ?? null,
    product_variants: undefined,
  };
}

// ─── 1. List Reservations (Staff & Admin) ───────────────────────────────────
