// Maps a refused (4xx) counter sale to a till message key. The server's raw text can carry
// UUIDs and English, so it is never returned: the caller logs it and shows the key.
// Codes: ST001 insufficient stock (stock trigger), ST002 variant not found (post_counter_sale),
// ST077 till count refused, ST078 till count on a reserved item (S4); S6: ST083 price raise past the owner's
// rule, ST084 payments that do not add up, ST085 debt without a known till customer, ST091 debt turned off (limit 0);
// ST096 a line discount that is not usable, ST097 a line discount on a gift box.
// Bundle errors carry no code: route "Unknown or inactive bundle"; counter-pricing
// "Unknown bundle <id>" and "Variant <id> is not in bundle <id>".
export function counterSaleErrorKey(status: number, code?: string, message?: string): string {
  if (status === 401) return "Admin.Counter.sessionExpired";
  if (status === 429) return "Admin.Counter.tooManyRequests";
  if (code === "ST001") return "Admin.Counter.outOfStock";
  if (code === "ST002") return "Admin.Counter.variantNotFound";
  if (code === "ST077") return "Admin.Counter.tillCountRefused";
  if (code === "ST078") return "Admin.Counter.tillCountReserved";
  if (code === "ST083") return "Admin.Counter.priceRaiseNotAllowed";
  if (code === "ST084") return "Admin.Counter.invalidPayments";
  if (code === "ST085") return "Admin.Counter.customerRequired";
  if (code === "ST091") return "Admin.Counter.debtTurnedOff";
  if (code === "ST093") return "Admin.Counter.zeroSaleSellerBlocked";
  if (code === "ST094") return "Admin.Counter.zeroSaleDisabledHint";
  if (code === "ST095") return "Admin.Counter.zeroSaleNoteRequired";
  if (code === "ST096") return "Admin.Counter.lineDiscountRefused";
  if (code === "ST097") return "Admin.Counter.lineDiscountBox";
  if (code === "ST206") return "Admin.Counter.channelRequiredError";
  if (code === "ST207") return "Admin.Counter.installmentNotEligibleError";
  if (code === "ST208") return "Admin.Counter.channelUnavailableError";
  if (status === 403) return "Admin.Counter.notAllowed";
  if (!code && /bundle/i.test(message ?? "")) return "Admin.Counter.bundleInvalid";
  return "Admin.Counter.errorFallback";
}
