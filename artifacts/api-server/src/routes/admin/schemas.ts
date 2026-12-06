import { z } from "zod";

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

const ProductTranslation = z
  .object({
    lang_code: z.enum(["az", "ru", "en"]),
    title: z.string().optional(),
    description: z.string().nullable().optional(),
  })
  .passthrough();

const ProductImage = z
  .object({
    url: z.string(),
    alt_text: z.string().nullable().optional(),
  })
  .passthrough();

const ProductSpec = z
  .object({
    spec_key: z.string(),
    spec_value: z.string(),
    sort_order: z.number().optional(),
  })
  .passthrough();

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const CreateProductSchema = z.object({
  sku: z.string().nullable().optional(),
  slug: z.string().trim().regex(SLUG_REGEX, "Slug must contain only lowercase letters, numbers, and hyphens"),
  price: z.number().finite().gt(0, "Price must be greater than 0").max(9999999),
  stock: z.number().int().min(0).max(999999).optional(),
  initial_quantity: z.number().int().min(0).max(999999).optional(),
  cost_price: z.number().min(0).max(9999999).optional(),
  unit_of_measure: z.string().optional(),
  track_stock: z.boolean().optional(),
  low_stock_threshold: z.number().int().min(0).max(999999).nullable().optional(),
  sort_order: z.number().int().min(-99999).max(99999).optional(),
  is_featured: z.boolean().optional(),
  is_on_sale: z.boolean().optional(),
  is_deal_of_day: z.boolean().optional(),
  brand: z.string().nullable().optional(),
  original_price: z.number().finite().gt(0, "Original price must be greater than 0").max(9999999).nullable().optional(),
  translations: z
    .array(ProductTranslation)
    .refine(
      (arr) => new Set(arr.map((t) => t.lang_code)).size === arr.length,
      "Duplicate lang_code in translations",
    )
    .optional(),
  images: z.array(ProductImage).optional(),
  category_ids: z.array(z.string()).optional(),
  specs: z.array(ProductSpec).optional(),
}).refine(
  (d) => d.original_price == null || d.original_price > d.price,
  { message: "Original price must be greater than price", path: ["original_price"] },
).refine(
  (d) => !d.is_on_sale || (d.original_price != null && d.original_price > d.price),
  { message: "Original price is required when product is on sale", path: ["original_price"] },
);

export const UpdateProductStockSchema = z.object({
  stock: z.number().int().min(0).max(999999),
  reason: z.string().trim().max(100).optional(),
  note: z.string().max(500).nullable().optional(),
});

// Update sends the same full payload as create in the admin UI.
export const UpdateProductSchema = CreateProductSchema;

// --- Coupons --------------------------------------------------------------

export const CreateCouponSchema = z.object({
  code: z.string().trim().min(1, "Coupon code is required").max(50),
  description: z.string().nullable().optional(),
  discount_type: z.enum(["percentage", "fixed"]),
  discount_value: z.number(),
  min_order_amount: z.number().nullable().optional(),
  max_uses: z.number().nullable().optional(),
  max_uses_per_user: z.number().nullable().optional(),
  scope: z.string().optional(),
  scope_ids: z.array(z.string()).nullable().optional(),
  is_active: z.boolean().optional(),
  starts_at: z.string().nullable().optional(),
  expires_at: z.string().nullable().optional(),
});

// Update is a partial: the handler treats `code` as optional (`code?.toUpperCase()`)
// and tolerates missing fields, so every subset of the create payload is valid.
export const UpdateCouponSchema = CreateCouponSchema.partial();

// --- Banners --------------------------------------------------------------

export const CreateBannerSchema = z.object({
  title: z.string(),
  subtitle: z.string().nullable().optional(),
  image_url: z.string().nullable().optional(),
  cta_text: z.string().nullable().optional(),
  cta_url: z.string().nullable().optional(),
  sort_order: z.number().optional(),
  active: z.boolean().optional(),
});

// Update sends the same shape as create (including the toggle-active path which
// spreads the full banner record; extra keys like `id`/`created_at` are stripped).
export const UpdateBannerSchema = CreateBannerSchema;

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

export const CreateBrandSchema = z.object({
  name: z.string().min(1).max(100),
  logo_url: z.string().min(1).max(100_000).regex(logoUrlPattern,
    "Must be a data:image/svg+xml URI or https:// URL"),
  sort_order: z.number().int().min(0).max(999).optional(),
  is_active: z.boolean().optional(),
});

export const UpdateBrandSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  logo_url: z.string().min(1).max(100_000).regex(logoUrlPattern,
    "Must be a data:image/svg+xml URI or https:// URL").optional(),
  sort_order: z.number().int().min(0).max(999).optional(),
  is_active: z.boolean().optional(),
});

export const ReorderBrandsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).refine(
    (arr) => new Set(arr).size === arr.length,
    "Duplicate IDs are not allowed"
  ),
});

// --- Comments, Settings & WhatsApp ---------------------------------------

export const UpdateCommentSchema = z.object({
  approved: z.boolean(),
});

const PositiveIntString = z.string().regex(/^[1-9]\d*$/, "Must be a positive integer");

export const UpdateStoreSettingsSchema = z
  .object({
    brand_banner_enabled: z.enum(["true", "false"]).optional(),
    low_stock_threshold: PositiveIntString.optional(),
    dead_stock_days: PositiveIntString.optional(),
    reorder_target_days: PositiveIntString.optional(),
    reorder_velocity_window_days: PositiveIntString.optional(),
    reorder_min_sales: PositiveIntString.optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one setting must be provided",
  });

export const WhatsappTestSchema = z.object({
  phone: z.string().trim().min(1, "phone is required"),
});
