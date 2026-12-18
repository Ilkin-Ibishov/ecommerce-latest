import type { ZodError } from "zod";

/**
 * The text of a failed validation for an `{ error }` response. ZodError.message is a JSON dump, and the
 * admin forms show `error` as it is. Our own messages ("custom") name their field already; Zod's built-in
 * ones ("Required") get the field in front.
 */
export function zodErrorText(error: ZodError): string {
  return error.issues
    .map((i) => (i.code === "custom" || i.path.length === 0 ? i.message : `${i.path.join(".")}: ${i.message}`))
    .join("; ");
}
