import { z } from "zod";
import { CreateCategoryBody } from "@workspace/api-zod";
import { isStErrorCode } from "../../lib/db-error";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CategoryTranslationSchema = z.object({
  lang_code: z.enum(["az", "ru", "en"]),
  title: z.string().trim().min(1),
});

export const CategoryWriteSchema = CreateCategoryBody.extend({
  slug: z.string().trim().regex(SLUG_REGEX, "Slug must contain only lowercase letters, numbers, and hyphens"),
  translations: z
    .array(CategoryTranslationSchema)
    .refine(
      (arr) => new Set(arr.map((t) => t.lang_code)).size === arr.length,
      "Duplicate lang_code in translations",
    )
    .optional(),
  position: z.number().int().min(0).optional(),
});

export type CategoryWrite = z.infer<typeof CategoryWriteSchema>;

/** S12 rule 8: the Azerbaijani name is required. Checked by the handlers so the schema stays reusable. */
export function missingAzName(translations: CategoryWrite["translations"]): boolean {
  return !(translations ?? []).some((t) => t.lang_code === "az" && t.title.length > 0);
}

/** S12 category RPC errors (migrations 20261213231400..231600). ST016 and ST018 keep the shared map. */
const CATEGORY_ERRORS: Array<[string, number, string]> = [
  ["ST016", 404, "Category not found"],
  ["ST200", 400, "The order must list every category under that parent exactly once"],
  ["ST201", 400, "Products cannot move to the category being deleted"],
  ["ST202", 400, "Target category not found"],
  ["ST203", 409, "This category has products: choose the category they move to"],
];

export function categoryRpcError(err: unknown): { status: number; error: string } | null {
  for (const [code, status, error] of CATEGORY_ERRORS) {
    if (isStErrorCode(err, code)) return { status, error };
  }
  return null;
}

export async function validateParentCategory(
  admin: NonNullable<Express.Request["admin"]>,
  parentId: string,
  selfId?: string,
): Promise<string | null> {
  if (selfId && parentId === selfId) {
    return "Category cannot be its own parent";
  }
  const { data: parent, error } = await admin
    .from("categories")
    .select("id, parent_id")
    .eq("id", parentId)
    .maybeSingle();
  if (error) {
    throw error; // central errorHandler logs it and answers a generic 500
  }
  if (!parent) {
    return "Parent category not found";
  }
  if (parent.parent_id !== null) {
    return "Parent category must be a root category";
  }
  if (selfId) {
    const { data: children, error: childErr } = await admin
      .from("categories")
      .select("id")
      .eq("parent_id", selfId)
      .limit(1);
    if (childErr) {
      throw childErr;
    }
    if (children && children.length > 0) {
      return "Cannot move a category that has subcategories under another parent";
    }
  }
  return null;
}

type CategoryFields = Pick<CategoryWrite, "icon_url" | "parent_id" | "translations">;

/**
 * The save function replaces the image, parent and names on every edit, so a PATCH that leaves a
 * field out (e.g. a status toggle) must send the current value, never null or an empty list.
 * Returns null when the category does not exist in this store.
 */
export async function fillOmittedCategoryFields(
  admin: NonNullable<Express.Request["admin"]>,
  id: string,
  body: CategoryFields,
): Promise<Required<CategoryFields> | null> {
  const { data, error } = await admin
    .from("categories")
    .select("icon_url, parent_id, category_translations(lang_code, title)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const current = (data.category_translations ?? []) as NonNullable<CategoryWrite["translations"]>;
  return {
    icon_url: body.icon_url !== undefined ? body.icon_url : data.icon_url,
    parent_id: body.parent_id !== undefined ? body.parent_id : data.parent_id,
    translations: body.translations !== undefined ? body.translations : current,
  };
}
