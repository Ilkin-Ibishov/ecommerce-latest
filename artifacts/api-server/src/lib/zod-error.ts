import { z, type ZodError } from "zod";

/**
 * The text of a failed validation for an `{ error }` response. ZodError.message is a JSON dump, and the
 * admin forms show `error` as it is. Zod's built-in messages ("Required") get the field in front; our own
 * messages (any other text, e.g. "Supplier name is required") already name their field, so they stay as they are,
 * except inside a list, where only the path says which row is wrong.
 */
export function zodErrorText(error: ZodError): string {
  return error.issues
    .map((i) => {
      const isZodDefault = z.defaultErrorMap(i, { data: undefined, defaultError: "" }).message === i.message;
      const inList = i.code !== "custom" && i.path.some((p) => typeof p === "number");
      return i.path.length > 0 && (isZodDefault || inList) ? `${i.path.join(".")}: ${i.message}` : i.message;
    })
    .join("; ");
}
