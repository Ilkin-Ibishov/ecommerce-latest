/**
 * Design D state tones, one map for the whole shop admin and shop window. A tone names what a state
 * means (done, needs care, lost); <Badge variant={tone}> draws it as a tinted pill, `TONE_TEXT`
 * colours a bare number and `TONE_FILL` a bar.
 */
export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "ink";

export const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  info: "text-muted-foreground",
  ink: "text-foreground",
};

export const TONE_FILL: Record<Tone, string> = {
  neutral: "bg-foreground",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  info: "bg-subtle",
  ink: "bg-foreground",
};

/**
 * Tone of a stock number: out (zero or less) = danger, `low` = warning, otherwise neutral. `low` is the
 * caller's own idea of "few left" (a product's threshold, the backend signal); no threshold is invented here.
 */
export function stockTone(qty: number | null | undefined, low: boolean): Tone {
  if (qty !== null && qty !== undefined && qty <= 0) return "danger";
  return low ? "warning" : "neutral";
}

/** Order status: open work is neutral, waiting is amber, done is green, lost is red, cancelled is grey. */
const ORDER_STATUS_TONE: Record<string, Tone> = {
  pending: "warning",
  phone_verified: "neutral",
  preparing: "neutral",
  ready_for_dispatch: "neutral",
  shipped: "neutral",
  delivery_failed: "warning",
  delivered: "success",
  refused_at_delivery: "danger",
  cancelled: "info",
};

export function orderStatusTone(status: string): Tone {
  return ORDER_STATUS_TONE[status] ?? "info";
}

/** Customer notification delivery status (WhatsApp, SMS, e-mail). */
const NOTIFICATION_STATUS_TONE: Record<string, Tone> = {
  sent: "success",
  pending: "warning",
  retrying: "warning",
  failed: "danger",
};

export function notificationStatusTone(status: string): Tone {
  return NOTIFICATION_STATUS_TONE[status] ?? "info";
}
