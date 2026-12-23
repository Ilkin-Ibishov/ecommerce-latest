// A product created from a goods receipt: what the short dialog starts with, checks and sends. Pure: no React, no requests.
import { ApiError } from "@/lib/api-client";
import { isScanCode } from "@/lib/receipt-entry";
import { slugFromTitle } from "@/lib/slug";

/** The highest price and cost the API accepts. */
const MAX_AMOUNT = 9999999;
const MAX_QUANTITY = 999999;

export interface NewProductForm {
  title: string;
  barcode: string;
  categoryId: string;
  price: string;
  cost: string;
  /** The "Pulsuz" tick: the server refuses an opening cost of 0 without it. */
  free: boolean;
  quantity: string;
}

/** What was not found, with the numbers typed beside it. Digits are a barcode, anything else is the start of a name. */
export function newProductForm(entry: { name: string; quantity: number; unitCost: number | undefined }): NewProductForm {
  const code = isScanCode(entry.name);
  return {
    title: code ? "" : entry.name.trim(),
    barcode: code ? entry.name.trim() : "",
    categoryId: "",
    price: "",
    cost: entry.unitCost === undefined ? "" : String(entry.unitCost),
    free: false,
    quantity: String(entry.quantity),
  };
}

export type NewProductErrors = Partial<Record<"title" | "category" | "price" | "cost" | "quantity", "missing" | "invalid" | "tooHigh" | "needsTick">>;

const amount = (text: string) => (text.trim() === "" ? NaN : Number(text));

export function checkNewProduct(form: NewProductForm): NewProductErrors {
  const [price, cost, quantity] = [amount(form.price), amount(form.cost), amount(form.quantity)];
  const errors: NewProductErrors = {};
  // The address is made from the name, so a name of signs alone is no name either.
  if (!slugFromTitle(form.title)) errors.title = "missing";
  if (!form.categoryId) errors.category = "missing";
  if (!(price > 0)) errors.price = "invalid";
  else if (price > MAX_AMOUNT) errors.price = "tooHigh";
  if (!(cost >= 0)) errors.cost = "invalid";
  else if (cost > MAX_AMOUNT) errors.cost = "tooHigh";
  else if (cost === 0 && !form.free) errors.cost = "needsTick";
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) errors.quantity = "invalid";
  return errors;
}

/** The body of POST /admin/products. The invoice cost becomes the opening cost; stock comes only with the receipt. */
export function newProductBody(form: NewProductForm) {
  const title = form.title.trim();
  const cost = Number(form.cost);
  return {
    slug: slugFromTitle(title),
    barcode: form.barcode.trim() || null,
    barcode_source: "manufacturer" as const,
    price: Number(form.price),
    stock: 0,
    cost_price: cost,
    ...(cost === 0 ? { cost_is_free: true } : {}),
    translations: [{ lang_code: "az" as const, title }],
    category_ids: [form.categoryId],
  };
}

/** Which of the dialog's own messages an answer of the server gets. */
export function newProductProblem(err: unknown): "nameTaken" | "barcodeTaken" | "planLimit" | "other" {
  if (!(err instanceof ApiError)) return "other";
  if (err.code === "products_slug_key") return "nameTaken";
  if (err.code === "variant_barcodes_store_barcode_key") return "barcodeTaken";
  const reason = (err.body as { reason?: unknown } | null | undefined)?.reason;
  return reason === "plan_limit" || err.message === "plan_limit_reached" ? "planLimit" : "other";
}
