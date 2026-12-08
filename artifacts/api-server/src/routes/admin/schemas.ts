import { z } from "zod";
import {
  CreateAdminProductBody,
  SetProductStockBody,
  CreateCouponBody,
  UpdateCouponBody,
  CreateBannerBody,
  UpdateBannerBody,
  CreateBrandBody,
  UpdateBrandBody,
  ReorderBrandsBody,
  UpdateCommentBody,
  UpdateStoreSettingsBody,
  SendWhatsappTestBody,
} from "@workspace/api-zod";

// Local Zod schemas for admin write endpoints that previously lacked validation
// (product / coupon / banner). No matching schemas exist in `@workspace/api-zod`,
// so they are defined here, co-located with the routes (design §3, R11.2).
//
// These are intentionally permissive: they accept every field the handlers read
// and mirror the exact payloads the admin UI sends today, so all currently-valid
// requests keep identical behavior (R11.4). Handlers still read `req.body`, so
// validation only gates malformed input (-> 400, R11.3) without changing what a
// valid handler observes. Unknown keys are stripped by Zod's default object
// behavior (never rejected), which keeps spread payloads like `{ ...banner }`
// passing.

// --- Products -------------------------------------------------------------
// Base shapes come from the OpenAPI spec (generated into @workspace/api-zod). The local
// extensions keep the rules the handlers always enforced: a trimmed slug, a trimmed stock
// reason, no duplicate translation languages, and the price rules below.

const ProductTranslation = z
  .object({
    lang_code: z.enum(["az", "ru", "en"]),
    title: z.string().optional(),
    description: z.string().nullable().optional(),
  })
  .passthrough();

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const CreateProductSchema = CreateAdminProductBody.extend({
  slug: z.string().trim().regex(SLUG_REGEX, "Slug must contain only lowercase letters, numbers, and hyphens"),
  translations: z
    .array(ProductTranslation)
    .refine(
      (arr) => new Set(arr.map((t) => t.lang_code)).size === arr.length,
      "Duplicate lang_code in translations",
    )
    .optional(),
}).refine(
  (d) => d.original_price == null || d.original_price > d.price,
  { message: "Original price must be greater than price", path: ["original_price"] },
).refine(
  (d) => !d.is_on_sale || (d.original_price != null && d.original_price > d.price),
  { message: "Original price is required when product is on sale", path: ["original_price"] },
);

// Update sends the same full payload as create in the admin UI.
export const UpdateProductSchema = CreateProductSchema;

export const UpdateProductStockSchema = SetProductStockBody.extend({
  reason: z.string().trim().max(100).optional(),
});

// --- Coupons --------------------------------------------------------------

export const CreateCouponSchema = CreateCouponBody.extend({
  code: z.string().trim().min(1, "Coupon code is required").max(50),
});

// Update is a partial: the handler treats `code` as optional (`code?.toUpperCase()`)
// and tolerates missing fields, so every subset of the create payload is valid.
export const UpdateCouponSchema = UpdateCouponBody.extend({
  code: z.string().trim().min(1).max(50).optional(),
});

// --- Banners --------------------------------------------------------------

export const CreateBannerSchema = CreateBannerBody;

// Update sends the same shape as create (including the toggle-active path which
// spreads the full banner record; extra keys like `id`/`created_at` are stripped).
export const UpdateBannerSchema = UpdateBannerBody;

// --- Orders ---------------------------------------------------------------

const OrderItemSchema = z.object({
  product_id: z.string().uuid(),
  variant_id: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(99),
});

export const OrderBodySchema = z.object({
  items: z.array(OrderItemSchema).min(1).max(50),
  customer_name: z.string().min(1).max(200),
  customer_phone: z.string().min(1).max(30),
  delivery_address: z.string().min(1).max(500),
  notes: z.string().max(1000).nullable().optional(),
  coupon_code: z.string().max(50).optional(),
  displayed_total: z.number().nonnegative(),
  displayed_delivery_fee: z.number().nonnegative().nullable().optional(),
});

// --- Brands ---------------------------------------------------------------

const logoUrlPattern = /^(data:image\/svg\+xml|https:\/\/)/;

const brandSortOrder = z.number().int().min(0).max(999).optional();
const brandLogoUrl = z.string().min(1).max(100_000).regex(logoUrlPattern,
  "Must be a data:image/svg+xml URI or https:// URL");

export const CreateBrandSchema = CreateBrandBody.extend({
  name: z.string().min(1).max(100),
  logo_url: brandLogoUrl,
  sort_order: brandSortOrder,
});

export const UpdateBrandSchema = UpdateBrandBody.extend({
  name: z.string().min(1).max(100).optional(),
  logo_url: brandLogoUrl.optional(),
  sort_order: brandSortOrder,
});

export const ReorderBrandsSchema = ReorderBrandsBody.extend({
  ids: z.array(z.string().uuid()).min(1).refine(
    (arr) => new Set(arr).size === arr.length,
    "Duplicate IDs are not allowed"
  ),
});

// --- Comments, Settings & WhatsApp ---------------------------------------

export const UpdateCommentSchema = UpdateCommentBody;


export const UpdateStoreSettingsSchema = UpdateStoreSettingsBody
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one setting must be provided",
  });

export const WhatsappTestSchema = SendWhatsappTestBody.extend({
  phone: z.string().trim().min(1, "phone is required"),
});
