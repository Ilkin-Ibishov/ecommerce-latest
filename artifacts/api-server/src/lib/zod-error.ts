import { z, type ZodError } from "zod";

/**
 * The text of a failed validation for an `{ error }` response. ZodError.message is a JSON dump, and the
 * admin forms show `error` as it is. Zod's built-in messages ("Required") get the field in front; our own
 * messages (any other text, e.g. "Supplier name is required") already name their field, so they stay as they are.
 */
export function zodErrorText(error: ZodError): string {
  return error.issues
    .map((i) => {
      const isZodDefault = z.defaultErrorMap(i, { data: undefined, defaultError: "" }).message === i.message;
      return !isZodDefault || i.path.length === 0 ? i.message : `${i.path.join(".")}: ${i.message}`;
    })
    .join("; ");
}
