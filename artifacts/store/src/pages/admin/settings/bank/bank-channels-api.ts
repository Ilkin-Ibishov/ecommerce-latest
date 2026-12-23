import { apiUrl } from "@/lib/api";
import { adminJson, AdminApiError } from "@/lib/admin-fetch";
import { cashErrorKey } from "@/components/admin/cash/cash-api";
import type { TranslationKey } from "@/lib/i18n/messages";

export {
  formatPct,
  groupChannelsByTerminal,
  parseDecimal2,
  parseWholeInt,
  validateInstallmentRows,
  validateRateInputs,
} from "./bank-channels-validation";

export type ChannelKind = "pos" | "installment";

export interface PaymentChannel {
  id: string;
  kind: ChannelKind;
  label: string;
  bank_name: string;
  term_months: number | null;
  pos_channel_id: string | null;
  refund_returns_commission: boolean;
  markup_pct: number;
  active: boolean;
  created_at: string;
  rate_set: boolean;
  current_pct: number | null;
  current_fixed_fee: number | null;
  rate_updated_at: string | null;
}

export interface PaymentChannelsResponse {
  owner: boolean;
  installment_default_months?: number | null;
  channels: PaymentChannel[];
}

export interface PaymentChannelRateRow {
  id: string;
  pct: number;
  fixed_fee: number;
  prev_pct: number | null;
  prev_fixed_fee: number | null;
  created_by: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface InstallmentTermDraft {
  key: string;
  term_months: string;
  pct: string;
  fixed_fee: string;
  markup_pct: string;
}

export interface TerminalGroup {
  terminal: PaymentChannel;
  planGroups: Array<{ label: string; plans: PaymentChannel[] }>;
}

export function paymentChannelErrorKey(e: unknown): TranslationKey {
  if (e instanceof AdminApiError) {
    if (e.code === "ST177") return "Admin.Money.errChannelRateRange";
    if (!e.code && e.status === 409) return "Admin.Money.errChannelConflict";
  }
  return cashErrorKey(e);
}

export function fetchPaymentChannels(): Promise<PaymentChannelsResponse> {
  return adminJson<PaymentChannelsResponse>(apiUrl("/admin/payment-channels"));
}

export function createPaymentChannels(body: Record<string, unknown>): Promise<{ channels: PaymentChannel[] }> {
  return adminJson<{ channels: PaymentChannel[] }>(apiUrl("/admin/payment-channels"), {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updatePaymentChannel(
  id: string,
  patch: Record<string, unknown>,
): Promise<PaymentChannel & { deactivated_plans_count?: number }> {
  return adminJson<PaymentChannel & { deactivated_plans_count?: number }>(apiUrl(`/admin/payment-channels/${id}`), {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function fetchChannelRateHistory(id: string): Promise<{ channel_id: string; items: PaymentChannelRateRow[] }> {
  return adminJson<{ channel_id: string; items: PaymentChannelRateRow[] }>(apiUrl(`/admin/payment-channels/${id}/rates`));
}

export function addChannelRate(id: string, pct: number, fixedFee: number): Promise<Record<string, unknown>> {
  return adminJson<Record<string, unknown>>(apiUrl(`/admin/payment-channels/${id}/rates`), {
    method: "POST",
    body: JSON.stringify({ pct, fixed_fee: fixedFee }),
  });
}

export function saveInstallmentDefault(months: number | null): Promise<{ installment_default_months: number | null }> {
  return adminJson<{ installment_default_months: number | null }>(apiUrl("/admin/payment-channels/settings"), {
    method: "PUT",
    body: JSON.stringify({ installment_default_months: months }),
  });
}
