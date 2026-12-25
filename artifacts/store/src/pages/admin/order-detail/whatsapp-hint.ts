/** Which sender a `shipped` message would leave from: the store's own, the platform's, none, or unknown (not the owner). */
export type WhatsAppSender = "own" | "platform" | "none" | null;

export type WhatsAppHintKind = "rule" | "noMessageStep" | "willSend" | "noPhone" | "notConnected";

/**
 * #709: what the status box says about WhatsApp, after #615 (the customer gets one message, when the order goes on
 * the way). Pure so it can be tested without rendering.
 */
export function whatsAppHintKind(input: {
  currentStatus: string;
  newStatus: string;
  hasPhone: boolean;
  sender: WhatsAppSender;
}): WhatsAppHintKind {
  const { currentStatus, newStatus, hasPhone, sender } = input;
  if (newStatus === currentStatus) return "rule";
  if (newStatus !== "shipped") return "noMessageStep";
  if (!hasPhone) return "noPhone";
  if (sender === "none") return "notConnected";
  return "willSend";
}
