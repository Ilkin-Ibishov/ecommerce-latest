/**
 * A WhatsApp link that opens a chat for a phone number (optionally prefilled with `text`), or null when the
 * phone cannot be read. Azerbaijani numbers come as +994…, 994…, 0… or the bare 9 digits.
 */
export function whatsappLink(phone: string | null | undefined, text = ""): string | null {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `994${digits.slice(1)}`;
  else if (digits.length === 9) digits = `994${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  const base = `https://wa.me/${digits}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
