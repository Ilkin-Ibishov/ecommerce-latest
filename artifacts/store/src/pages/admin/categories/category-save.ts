import { AdminApiError } from "@/lib/admin-fetch";
import { SLUG_PATTERN, slugFromTitle } from "@/lib/slug";
import type { Translation } from "./category-tree";

export type CategoryIssue = "titleRequired" | "slugRequired" | "slugInvalid" | "slugTaken";

/**
 * The slug to save and the first problem with the form. A new category with an empty address gets one made from its
 * name; an existing category's address is never made up for the owner.
 */
export function checkCategoryForm(
  form: { slug: string; translations: Translation[] },
  editing: boolean,
): { slug: string; issue: CategoryIssue | null } {
  const az = form.translations.find((tr) => tr.lang_code === "az")?.title.trim() ?? "";
  if (!az) return { slug: form.slug.trim(), issue: "titleRequired" };
  let slug = form.slug.trim();
  if (!slug && !editing) slug = slugFromTitle(az);
  if (!slug) return { slug, issue: "slugRequired" };
  if (!SLUG_PATTERN.test(slug)) return { slug, issue: "slugInvalid" };
  return { slug, issue: null };
}

/** Which translated message a refused save needs; null when the server's answer is not one we know (show the general error). */
export function categorySaveIssue(err: unknown): CategoryIssue | null {
  if (!(err instanceof AdminApiError)) return null;
  if (err.status === 409) return "slugTaken";
  if (err.status === 400 && /slug/i.test(err.message)) return "slugInvalid";
  if (err.status === 400 && /azerbaijani name/i.test(err.message)) return "titleRequired";
  return null;
}
