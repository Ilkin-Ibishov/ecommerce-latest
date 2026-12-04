SET local check_function_bodies = off;

CREATE EXTENSION "pg_trgm" SCHEMA "public";

CREATE EXTENSION "unaccent" SCHEMA "public";

CREATE SEQUENCE "public"."counter_sale_number_seq" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

CREATE TABLE "public"."admin_inbox_seen" (
  "user_id" uuid                     NOT NULL,
  "seen_at" timestamp with time zone NOT NULL,
  CONSTRAINT "admin_inbox_seen_pkey" PRIMARY KEY (user_id)
);

ALTER TABLE "public"."admin_inbox_seen"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."admin_inbox_seen" FROM "anon", "authenticated";

CREATE TABLE "public"."audit_log" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "actor_id"   uuid,
  "action"     text                     NOT NULL,
  "entity"     text                     NOT NULL,
  "entity_id"  uuid,
  "changes"    jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "audit_log_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."audit_log"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."banners" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "title"      text                     NOT NULL,
  "subtitle"   text,
  "image_url"  text,
  "cta_text"   text,
  "cta_url"    text,
  "sort_order" integer                  NOT NULL DEFAULT 0,
  "active"     boolean                  NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "banners_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."banners"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."brand_entries" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "name"       text                     NOT NULL,
  "logo_url"   text                     NOT NULL,
  "sort_order" integer                  NOT NULL DEFAULT 0,
  "is_active"  boolean                  NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "brand_entries_pkey" PRIMARY KEY (id),
  CONSTRAINT "brand_entries_sort_order_check" CHECK (((sort_order >= 0) AND (sort_order <= 999)))
);

ALTER TABLE "public"."brand_entries"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."bundle_lines" (
  "bundle_id"  uuid    NOT NULL,
  "variant_id" uuid    NOT NULL,
  "quantity"   integer NOT NULL,
  CONSTRAINT "bundle_lines_pkey" PRIMARY KEY (bundle_id, variant_id),
  CONSTRAINT "bundle_lines_quantity_check" CHECK ((quantity > 0))
);

ALTER TABLE "public"."bundle_lines"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."bundles" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "name"         text                     NOT NULL,
  "bundle_price" numeric(10,2),
  "is_active"    boolean                  NOT NULL DEFAULT true,
  "created_by"   uuid                     NOT NULL,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "bundles_bundle_price_check" CHECK ((bundle_price >= (0)::numeric)),
  CONSTRAINT "bundles_name_check" CHECK ((char_length(TRIM(BOTH FROM name)) > 0)),
  CONSTRAINT "bundles_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."bundles"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."cart_items" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid,
  "session_id" text,
  "product_id" uuid                     NOT NULL,
  "variant_id" uuid,
  "quantity"   integer                  NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "cart_items_owner" CHECK (((user_id IS NOT NULL) OR (session_id IS NOT NULL))),
  CONSTRAINT "cart_items_pkey" PRIMARY KEY (id),
  CONSTRAINT "cart_items_quantity_check" CHECK ((quantity > 0))
);

ALTER TABLE "public"."cart_items"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."categories" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "slug"       text                     NOT NULL,
  "icon_url"   text,
  "parent_id"  uuid,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "categories_pkey" PRIMARY KEY (id),
  CONSTRAINT "categories_slug_key" UNIQUE (slug)
);

ALTER TABLE "public"."categories"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."category_translations" (
  "id"          uuid NOT NULL DEFAULT gen_random_uuid(),
  "category_id" uuid NOT NULL,
  "lang_code"   text NOT NULL,
  "title"       text NOT NULL,
  CONSTRAINT "category_translations_category_id_lang_code_key" UNIQUE (category_id, lang_code),
  CONSTRAINT "category_translations_lang_code_check" CHECK ((lang_code = ANY (ARRAY['az'::text, 'ru'::text, 'en'::text]))),
  CONSTRAINT "category_translations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."category_translations"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."comments" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "product_id" uuid                     NOT NULL,
  "content"    text                     NOT NULL,
  "approved"   boolean                  NOT NULL DEFAULT false,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "rating"     integer,
  CONSTRAINT "comments_pkey" PRIMARY KEY (id),
  CONSTRAINT "comments_rating_check" CHECK (((rating >= 1) AND (rating <= 5)))
);

ALTER TABLE "public"."comments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."counter_sale_lines" (
  "sale_id"              uuid          NOT NULL,
  "line_no"              integer       NOT NULL,
  "variant_id"           uuid          NOT NULL,
  "quantity"             integer       NOT NULL,
  "list_unit_price"      numeric(10,2) NOT NULL,
  "charged_unit_price"   numeric(10,2) NOT NULL,
  "bundle_id"            uuid,
  "net_line_total"       numeric(12,2) NOT NULL,
  "price_mismatch"       boolean       NOT NULL DEFAULT false,
  "reservation_override" boolean       NOT NULL DEFAULT false,
  "posted_after_count"   boolean       NOT NULL DEFAULT false,
  CONSTRAINT "counter_sale_lines_charged_unit_price_check" CHECK ((charged_unit_price >= (0)::numeric)),
  CONSTRAINT "counter_sale_lines_line_no_check" CHECK ((line_no > 0)),
  CONSTRAINT "counter_sale_lines_net_line_total_check" CHECK ((net_line_total >= (0)::numeric)),
  CONSTRAINT "counter_sale_lines_pkey" PRIMARY KEY (sale_id, line_no),
  CONSTRAINT "counter_sale_lines_quantity_check" CHECK ((quantity > 0))
);

ALTER TABLE "public"."counter_sale_lines"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."counter_sale_payments" (
  "sale_id"    uuid                     NOT NULL,
  "method"     text                     NOT NULL,
  "amount"     numeric(12,2)            NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "counter_sale_payments_amount_check" CHECK ((amount >= (0)::numeric)),
  CONSTRAINT "counter_sale_payments_pkey" PRIMARY KEY (sale_id, method)
);

ALTER TABLE "public"."counter_sale_payments"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."counter_sale_payments" FROM "anon";

CREATE TABLE "public"."counter_sales" (
  "id"                 uuid                     NOT NULL,
  "sale_number"        bigint                   NOT NULL DEFAULT nextval('public.counter_sale_number_seq'::regclass),
  "payload_hash"       text                     NOT NULL,
  "sold_at"            timestamp with time zone NOT NULL,
  "posting_date"       timestamp with time zone NOT NULL,
  "payment_method"     text                     NOT NULL,
  "bundle_discount"    numeric(12,2)            NOT NULL DEFAULT 0,
  "owner_discount"     numeric(12,2)            NOT NULL DEFAULT 0,
  "total_amount"       numeric(12,2)            NOT NULL,
  "displayed_total"    numeric(12,2)            NOT NULL,
  "total_mismatch"     boolean                  NOT NULL DEFAULT false,
  "note"               text,
  "cashier_id"         uuid                     NOT NULL,
  "posted_by"          uuid                     NOT NULL,
  "status"             text                     NOT NULL,
  "needs_owner_reason" text,
  "resolved_by"        uuid,
  "resolved_at"        timestamp with time zone,
  "voided_by"          uuid,
  "voided_at"          timestamp with time zone,
  "void_reason"        text,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_counter_needs_owner_reason" CHECK (((status <> 'needs_owner'::text) OR (needs_owner_reason IS NOT NULL))),
  CONSTRAINT "chk_counter_void_attribution" CHECK (((status <> 'voided'::text) OR ((voided_by IS NOT NULL) AND (voided_at IS NOT NULL) AND (void_reason IS
    NOT NULL) AND (char_length(TRIM(BOTH FROM void_reason)) > 0)))),
  CONSTRAINT "counter_sales_bundle_discount_check" CHECK ((bundle_discount >= (0)::numeric)),
  CONSTRAINT "counter_sales_owner_discount_check" CHECK ((owner_discount >= (0)::numeric)),
  CONSTRAINT "counter_sales_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'card'::text, 'other'::text]))),
  CONSTRAINT "counter_sales_pkey" PRIMARY KEY (id),
  CONSTRAINT "counter_sales_sale_number_key" UNIQUE (sale_number),
  CONSTRAINT "counter_sales_status_check" CHECK ((status = ANY (ARRAY['posted'::text, 'needs_owner'::text, 'voided'::text]))),
  CONSTRAINT "counter_sales_total_amount_check" CHECK ((total_amount >= (0)::numeric))
);

ALTER TABLE "public"."counter_sales"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."coupon_usages" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "coupon_id"  uuid                     NOT NULL,
  "user_id"    uuid                     NOT NULL,
  "order_id"   uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "coupon_usages_coupon_id_user_id_order_id_key" UNIQUE (coupon_id, user_id, order_id),
  CONSTRAINT "coupon_usages_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."coupon_usages"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."coupons" (
  "id"                uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "code"              text                     NOT NULL,
  "description"       text,
  "discount_type"     text                     NOT NULL,
  "discount_value"    numeric(10,2)            NOT NULL,
  "min_order_amount"  numeric(10,2),
  "max_uses"          integer,
  "max_uses_per_user" integer,
  "used_count"        integer                  NOT NULL DEFAULT 0,
  "scope"             text                     NOT NULL DEFAULT 'global'::text,
  "scope_ids"         uuid[],
  "is_active"         boolean                  NOT NULL DEFAULT true,
  "starts_at"         timestamp with time zone,
  "expires_at"        timestamp with time zone,
  "created_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "coupons_code_key" UNIQUE (code),
  CONSTRAINT "coupons_discount_type_check" CHECK ((discount_type = ANY (ARRAY['percentage'::text, 'fixed'::text]))),
  CONSTRAINT "coupons_discount_value_check" CHECK ((discount_value > (0)::numeric)),
  CONSTRAINT "coupons_pkey" PRIMARY KEY (id),
  CONSTRAINT "coupons_scope_check" CHECK ((scope = ANY (ARRAY['global'::text, 'category'::text, 'product'::text])))
);

ALTER TABLE "public"."coupons"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."goods_receipt_costs" (
  "receipt_id"       uuid                     NOT NULL,
  "additional_costs" numeric(10,2),
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "goods_receipt_costs_additional_costs_check" CHECK ((additional_costs >= (0)::numeric)),
  CONSTRAINT "goods_receipt_costs_pkey" PRIMARY KEY (receipt_id)
);

ALTER TABLE "public"."goods_receipt_costs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."goods_receipt_line_costs" (
  "line_id"    uuid                     NOT NULL,
  "unit_cost"  numeric(10,2)            NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "goods_receipt_line_costs_pkey" PRIMARY KEY (line_id),
  CONSTRAINT "goods_receipt_line_costs_unit_cost_check" CHECK ((unit_cost >= (0)::numeric))
);

ALTER TABLE "public"."goods_receipt_line_costs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."goods_receipt_lines" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "receipt_id" uuid                     NOT NULL,
  "variant_id" uuid                     NOT NULL,
  "quantity"   numeric(12,3)            NOT NULL,
  "sort_order" integer                  NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY (id),
  CONSTRAINT "goods_receipt_lines_quantity_check" CHECK ((quantity > (0)::numeric))
);

ALTER TABLE "public"."goods_receipt_lines"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."goods_receipts" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "receipt_number" text                     NOT NULL,
  "supplier_id"    uuid,
  "posting_date"   timestamp with time zone NOT NULL DEFAULT now(),
  "reference_note" text,
  "note"           text,
  "status"         text                     NOT NULL DEFAULT 'draft'::text,
  "transaction_id" uuid,
  "created_by"     uuid,
  "posted_by"      uuid,
  "posted_at"      timestamp with time zone,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "goods_receipts_pkey" PRIMARY KEY (id),
  CONSTRAINT "goods_receipts_receipt_number_key" UNIQUE (receipt_number),
  CONSTRAINT "goods_receipts_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'posted'::text, 'reversed'::text])))
);

ALTER TABLE "public"."goods_receipts"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."notifications" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"         uuid,
  "type"            text                     NOT NULL,
  "channel"         text                     NOT NULL DEFAULT 'whatsapp'::text,
  "recipient"       text                     NOT NULL,
  "payload"         jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "status"          text                     NOT NULL DEFAULT 'pending'::text,
  "attempts"        integer                  NOT NULL DEFAULT 0,
  "last_attempt_at" timestamp with time zone,
  "sent_at"         timestamp with time zone,
  "error_message"   text,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "notifications_pkey" PRIMARY KEY (id),
  CONSTRAINT "notifications_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'retrying'::text, 'failed'::text])))
);

ALTER TABLE "public"."notifications"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."order_items" (
  "id"                     uuid          NOT NULL DEFAULT gen_random_uuid(),
  "order_id"               uuid          NOT NULL,
  "product_id"             uuid,
  "variant_id"             uuid,
  "product_title_snapshot" text          NOT NULL,
  "variant_title_snapshot" text,
  "product_price_snapshot" numeric(10,2) NOT NULL,
  "sku_snapshot"           text,
  "quantity"               integer       NOT NULL,
  "line_total"             numeric(10,2) NOT NULL,
  CONSTRAINT "order_items_pkey" PRIMARY KEY (id),
  CONSTRAINT "order_items_quantity_check" CHECK ((quantity > 0))
);

ALTER TABLE "public"."order_items"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."order_status_history" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "order_id"   uuid                     NOT NULL,
  "old_status" text,
  "new_status" text                     NOT NULL,
  "changed_at" timestamp with time zone NOT NULL DEFAULT now(),
  "changed_by" uuid,
  CONSTRAINT "order_status_history_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."order_status_history"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."orders" (
  "id"      uuid NOT NULL DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  CONSTRAINT "orders_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."orders"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."otp_requests" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "phone"      text                     NOT NULL,
  "code_hash"  text                     NOT NULL,
  "attempts"   integer                  NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone NOT NULL DEFAULT (now() + '00:10:00'::interval),
  CONSTRAINT "otp_requests_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."otp_requests"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."page_translations" (
  "id"               uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "page_id"          uuid                     NOT NULL,
  "locale"           character varying(2)     NOT NULL,
  "title"            character varying(200)   NOT NULL,
  "content"          text                     NOT NULL DEFAULT ''::text,
  "meta_title"       character varying(160),
  "meta_description" character varying(500),
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"       timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "page_translations_locale_check" CHECK (((locale)::text = ANY ((ARRAY['az'::character varying, 'ru'::character varying, 'en'::character varying])::text[]))),
  CONSTRAINT "page_translations_page_id_locale_key" UNIQUE (page_id, LOCALE),
  CONSTRAINT "page_translations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."page_translations"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."pages" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "slug"           character varying(100)   NOT NULL,
  "is_system"      boolean                  NOT NULL DEFAULT false,
  "published"      boolean                  NOT NULL DEFAULT false,
  "show_in_header" boolean                  NOT NULL DEFAULT false,
  "show_in_footer" boolean                  NOT NULL DEFAULT false,
  "sort_order"     integer                  NOT NULL DEFAULT 0,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "pages_pkey" PRIMARY KEY (id),
  CONSTRAINT "pages_slug_key" UNIQUE (slug),
  CONSTRAINT "pages_sort_order_check" CHECK (((sort_order >= 0) AND (sort_order <= 999))),
  CONSTRAINT "valid_slug" CHECK (((slug)::text ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text))
);

ALTER TABLE "public"."pages"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."payment_methods" (
  "code"   text    NOT NULL,
  "label"  text    NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  CONSTRAINT "payment_methods_pkey" PRIMARY KEY (code)
);

ALTER TABLE "public"."payment_methods"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."payment_methods" FROM "anon";

CREATE TABLE "public"."product_categories" (
  "product_id"  uuid NOT NULL,
  "category_id" uuid NOT NULL,
  CONSTRAINT "product_categories_pkey" PRIMARY KEY (product_id, category_id)
);

ALTER TABLE "public"."product_categories"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."product_images" (
  "id"         uuid    NOT NULL DEFAULT gen_random_uuid(),
  "product_id" uuid    NOT NULL,
  "url"        text    NOT NULL,
  "alt_text"   text,
  "sort_order" integer NOT NULL DEFAULT 0,
  "source"     text    NOT NULL DEFAULT 'paste'::text,
  CONSTRAINT "product_images_pkey" PRIMARY KEY (id),
  CONSTRAINT "product_images_source_check" CHECK ((source = ANY (ARRAY['search'::text, 'barcode'::text, 'paste'::text, 'upload'::text])))
);

ALTER TABLE "public"."product_images"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."product_option_types" (
  "id"         uuid    NOT NULL DEFAULT gen_random_uuid(),
  "product_id" uuid    NOT NULL,
  "name"       text    NOT NULL,
  "sort_order" integer NOT NULL DEFAULT 0,
  CONSTRAINT "product_option_types_pkey" PRIMARY KEY (id),
  CONSTRAINT "product_option_types_product_id_name_key" UNIQUE (product_id, name)
);

ALTER TABLE "public"."product_option_types"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."product_option_values" (
  "id"             uuid    NOT NULL DEFAULT gen_random_uuid(),
  "option_type_id" uuid    NOT NULL,
  "value"          text    NOT NULL,
  "sort_order"     integer NOT NULL DEFAULT 0,
  CONSTRAINT "product_option_values_option_type_id_value_key" UNIQUE (option_type_id, VALUE),
  CONSTRAINT "product_option_values_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."product_option_values"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."product_translations" (
  "id"          uuid NOT NULL DEFAULT gen_random_uuid(),
  "product_id"  uuid NOT NULL,
  "lang_code"   text NOT NULL,
  "title"       text NOT NULL,
  "description" text,
  CONSTRAINT "product_translations_lang_code_check" CHECK ((lang_code = ANY (ARRAY['az'::text, 'ru'::text, 'en'::text]))),
  CONSTRAINT "product_translations_pkey" PRIMARY KEY (id),
  CONSTRAINT "product_translations_product_id_lang_code_key" UNIQUE (product_id, lang_code)
);

ALTER TABLE "public"."product_translations"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."product_variants" (
  "id"                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "product_id"          uuid                     NOT NULL,
  "sku"                 text,
  "barcode"             text,
  "price"               numeric(10,2)            NOT NULL,
  "on_hand"             numeric(12,3)            NOT NULL DEFAULT 0,
  "unit_of_measure"     text                     NOT NULL DEFAULT 'pcs'::text,
  "track_stock"         boolean                  NOT NULL DEFAULT true,
  "low_stock_threshold" numeric(12,3),
  "is_default"          boolean                  NOT NULL DEFAULT false,
  "sort_order"          integer                  NOT NULL DEFAULT 0,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "product_variants_low_stock_threshold_check" CHECK ((low_stock_threshold >= (0)::numeric)),
  CONSTRAINT "product_variants_pkey" PRIMARY KEY (id),
  CONSTRAINT "product_variants_price_check" CHECK ((price >= (0)::numeric)),
  CONSTRAINT "product_variants_sku_key" UNIQUE (sku)
);

ALTER TABLE "public"."product_variants"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."products" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "sku"            text,
  "slug"           text                     NOT NULL,
  "brand"          text,
  "price"          numeric(10,2)            NOT NULL,
  "stock"          integer                  NOT NULL DEFAULT 0,
  "is_featured"    boolean                  NOT NULL DEFAULT false,
  "is_on_sale"     boolean                  NOT NULL DEFAULT false,
  "is_deal_of_day" boolean                  NOT NULL DEFAULT false,
  "sort_order"     integer                  NOT NULL DEFAULT 0,
  "search_vector"  tsvector,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "search_text"    text,
  "original_price" numeric(10,2),
  CONSTRAINT "products_original_price_check" CHECK (((original_price IS NULL) OR (original_price >= (0)::numeric))),
  CONSTRAINT "products_pkey" PRIMARY KEY (id),
  CONSTRAINT "products_price_check" CHECK ((price >= (0)::numeric)),
  CONSTRAINT "products_sku_key" UNIQUE (sku),
  CONSTRAINT "products_slug_key" UNIQUE (slug),
  CONSTRAINT "products_stock_check" CHECK ((stock >= 0))
);

ALTER TABLE "public"."products"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."reservations" (
  "id"                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "reservation_number" text                     NOT NULL,
  "variant_id"         uuid                     NOT NULL,
  "quantity"           numeric(12,3)            NOT NULL,
  "customer_name"      text                     NOT NULL,
  "customer_phone"     text                     NOT NULL,
  "hold_type"          text                     NOT NULL DEFAULT 'deposit'::text,
  "status"             text                     NOT NULL DEFAULT 'active'::text,
  "agreed_price"       numeric(10,2)            NOT NULL,
  "paid_amount"        numeric(10,2)            NOT NULL DEFAULT 0,
  "notes"              text,
  "expires_at"         timestamp with time zone,
  "created_by"         uuid                     NOT NULL,
  "fulfilled_by"       uuid,
  "fulfilled_at"       timestamp with time zone,
  "released_by"        uuid,
  "released_at"        timestamp with time zone,
  "release_reason"     text,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "chk_fulfilled_attribution" CHECK (((status <> 'fulfilled'::text) OR ((fulfilled_at IS NOT NULL) AND (fulfilled_by IS NOT NULL)))),
  CONSTRAINT "chk_released_attribution" CHECK (((status <> 'released'::text) OR ((released_at IS NOT NULL) AND (released_by IS NOT NULL)))),
  CONSTRAINT "reservations_agreed_price_check" CHECK ((agreed_price >= (0)::numeric)),
  CONSTRAINT "reservations_check" CHECK (((paid_amount >= (0)::numeric) AND (paid_amount <= agreed_price))),
  CONSTRAINT "reservations_customer_name_check" CHECK ((char_length(TRIM(BOTH FROM customer_name)) > 0)),
  CONSTRAINT "reservations_customer_phone_check" CHECK ((char_length(TRIM(BOTH FROM customer_phone)) > 0)),
  CONSTRAINT "reservations_hold_type_check" CHECK ((hold_type = ANY (ARRAY['deposit'::text, 'order_hold'::text, 'cart_hold'::text]))),
  CONSTRAINT "reservations_pkey" PRIMARY KEY (id),
  CONSTRAINT "reservations_quantity_check" CHECK ((quantity > (0)::numeric)),
  CONSTRAINT "reservations_reservation_number_key" UNIQUE (reservation_number),
  CONSTRAINT "reservations_status_check" CHECK ((status = ANY (ARRAY['active'::text, 'fulfilled'::text, 'released'::text, 'expired'::text])))
);

ALTER TABLE "public"."reservations"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."site_settings" (
  "id"                          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "store_name"                  jsonb                    NOT NULL DEFAULT '{"az": "", "en": "", "ru": ""}'::jsonb,
  "colors"                      jsonb
    NOT NULL DEFAULT
    '{"text": "220 20% 10%", "muted": "220 10% 60%", "accent": "45 93% 47%", "primary": "220 70% 50%", "secondary": "220 20% 20%", "background": "0 0% 100%"}'::jsonb,
  "fonts"                       jsonb                    NOT NULL DEFAULT '{"body": "Inter", "heading": "Inter"}'::jsonb,
  "logo_url"                    text,
  "favicon_url"                 text,
  "contact"                     jsonb                    NOT NULL DEFAULT '{"email": "", "phone": "", "address": "", "social_links": {}}'::jsonb,
  "working_hours"               jsonb                    NOT NULL DEFAULT '{"az": "", "en": "", "ru": ""}'::jsonb,
  "footer_text"                 jsonb                    NOT NULL DEFAULT '{"az": "", "en": "", "ru": ""}'::jsonb,
  "created_at"                  timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"                  timestamp with time zone NOT NULL DEFAULT now(),
  "allow_negative_stock"        boolean                  NOT NULL DEFAULT false,
  "delivery_fee_azn"            numeric(10,2),
  "free_delivery_threshold_azn" numeric(10,2),
  CONSTRAINT "single_row" CHECK ((id = '00000000-0000-0000-0000-000000000001'::uuid)),
  CONSTRAINT "site_settings_delivery_fee_azn_check" CHECK ((delivery_fee_azn >= (0)::numeric)),
  CONSTRAINT "site_settings_free_delivery_threshold_azn_check" CHECK ((free_delivery_threshold_azn > (0)::numeric)),
  CONSTRAINT "site_settings_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."site_settings"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."size_guides" (
  "id"               uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "category_id"      uuid                     NOT NULL,
  "headers"          jsonb                    NOT NULL DEFAULT '[]'::jsonb,
  "rows"             jsonb                    NOT NULL DEFAULT '[]'::jsonb,
  "measurement_unit" text                     NOT NULL DEFAULT 'cm'::text,
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"       timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "size_guides_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."size_guides"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stock_movement_costs" (
  "movement_id"            uuid                     NOT NULL,
  "variant_id"             uuid                     NOT NULL,
  "posting_date"           timestamp with time zone NOT NULL,
  "created_at"             timestamp with time zone NOT NULL,
  "quantity_delta"         numeric(12,3)            NOT NULL,
  "unit_cost"              numeric(10,2)            NOT NULL,
  "total_cost"             numeric(12,2)            NOT NULL,
  "running_quantity"       numeric(12,3)            NOT NULL,
  "running_cost_basis_qty" numeric(12,3)            NOT NULL,
  "running_avg_cost"       numeric(10,4)            NOT NULL,
  "has_unknown_cost_basis" boolean                  NOT NULL DEFAULT false,
  "computed_at"            timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "stock_movement_costs_pkey" PRIMARY KEY (movement_id),
  CONSTRAINT "stock_movement_costs_running_avg_cost_check" CHECK ((running_avg_cost >= (0)::numeric)),
  CONSTRAINT "stock_movement_costs_unit_cost_check" CHECK ((unit_cost >= (0)::numeric))
);

ALTER TABLE "public"."stock_movement_costs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stock_movements" (
  "id"             uuid          NOT NULL DEFAULT gen_random_uuid(),
  "variant_id"     uuid          NOT NULL,
  "location_id"    uuid,
  "quantity_delta" numeric(12,3) NOT NULL,
  CONSTRAINT "stock_movements_pkey" PRIMARY KEY (id),
  CONSTRAINT "stock_movements_quantity_delta_check" CHECK ((quantity_delta <> (0)::numeric))
);

ALTER TABLE "public"."stock_movements"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stocktake_line_snapshots" (
  "line_id"          uuid                     NOT NULL,
  "snapshot_on_hand" numeric(12,3)            NOT NULL,
  "captured_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "stocktake_line_snapshots_pkey" PRIMARY KEY (line_id)
);

ALTER TABLE "public"."stocktake_line_snapshots"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stocktake_lines" (
  "id"               uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "stocktake_id"     uuid                     NOT NULL,
  "variant_id"       uuid                     NOT NULL,
  "counter_id"       uuid                     NOT NULL,
  "counted_quantity" numeric(12,3)            NOT NULL,
  "location_note"    text,
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"       timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "stocktake_lines_counted_quantity_check" CHECK ((counted_quantity >= (0)::numeric)),
  CONSTRAINT "stocktake_lines_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."stocktake_lines"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stocktake_opening_costs" (
  "stocktake_id"      uuid                     NOT NULL,
  "variant_id"        uuid                     NOT NULL,
  "opening_unit_cost" numeric(10,2)            NOT NULL,
  "created_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "stocktake_opening_costs_opening_unit_cost_check" CHECK ((opening_unit_cost >= (0)::numeric)),
  CONSTRAINT "stocktake_opening_costs_pkey" PRIMARY KEY (stocktake_id, variant_id)
);

ALTER TABLE "public"."stocktake_opening_costs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stocktake_resolutions" (
  "stocktake_id"            uuid                     NOT NULL,
  "variant_id"              uuid                     NOT NULL,
  "resolution_type"         text                     NOT NULL,
  "chosen_line_id"          uuid,
  "resolved_quantity"       numeric(12,3)            NOT NULL,
  "resolved_line_count"     integer                  NOT NULL DEFAULT 0,
  "resolved_latest_line_at" timestamp with time zone NOT NULL DEFAULT now(),
  "resolved_by"             uuid,
  "resolved_at"             timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "stocktake_resolutions_pkey" PRIMARY KEY (stocktake_id, variant_id),
  CONSTRAINT "stocktake_resolutions_resolution_type_check" CHECK ((resolution_type = ANY (ARRAY['sum'::text, 'override'::text]))),
  CONSTRAINT "stocktake_resolutions_resolved_quantity_check" CHECK ((resolved_quantity >= (0)::numeric))
);

ALTER TABLE "public"."stocktake_resolutions"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."stocktakes" (
  "id"               uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "stocktake_number" text                     NOT NULL,
  "title"            text                     NOT NULL,
  "status"           text                     NOT NULL DEFAULT 'draft'::text,
  "is_opening_count" boolean                  NOT NULL DEFAULT false,
  "posting_date"     timestamp with time zone,
  "transaction_id"   uuid,
  "created_by"       uuid,
  "posted_by"        uuid,
  "posted_at"        timestamp with time zone,
  "notes"            text,
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"       timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "stocktakes_pkey" PRIMARY KEY (id),
  CONSTRAINT "stocktakes_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'posted'::text, 'cancelled'::text]))),
  CONSTRAINT "stocktakes_stocktake_number_key" UNIQUE (stocktake_number)
);

ALTER TABLE "public"."stocktakes"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."store_settings" (
  "key"         text                     NOT NULL,
  "value"       text                     NOT NULL,
  "description" text,
  "updated_at"  timestamp with time zone DEFAULT now(),
  CONSTRAINT "store_settings_pkey" PRIMARY KEY (key)
);

ALTER TABLE "public"."store_settings"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."suppliers" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "name"         text                     NOT NULL,
  "contact_info" text,
  "notes"        text,
  "is_active"    boolean                  NOT NULL DEFAULT true,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "suppliers_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."suppliers"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."users" (
  "id"              uuid                     NOT NULL,
  "phone"           text,
  "email"           text,
  "full_name"       text,
  "default_address" text,
  "role"            text                     NOT NULL DEFAULT 'customer'::text,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "users_phone_key" UNIQUE (phone),
  CONSTRAINT "users_pkey" PRIMARY KEY (id),
  CONSTRAINT "users_role_check" CHECK ((role = ANY (ARRAY['customer'::text, 'staff'::text, 'admin'::text])))
);

ALTER TABLE "public"."users"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."variant_barcodes" (
  "id"            uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "variant_id"    uuid                     NOT NULL,
  "barcode"       text                     NOT NULL,
  "pack_quantity" numeric(12,3)            NOT NULL DEFAULT 1,
  "pack_unit"     text                     NOT NULL DEFAULT 'pcs'::text,
  "source"        text                     NOT NULL DEFAULT 'manufacturer'::text,
  "is_primary"    boolean                  NOT NULL DEFAULT true,
  "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "uq_variant_barcodes_variant_barcode" UNIQUE (variant_id, barcode),
  CONSTRAINT "variant_barcodes_pack_quantity_check" CHECK ((pack_quantity > (0)::numeric)),
  CONSTRAINT "variant_barcodes_pkey" PRIMARY KEY (id),
  CONSTRAINT "variant_barcodes_source_check" CHECK ((source = ANY (ARRAY['manufacturer'::text, 'internal'::text])))
);

ALTER TABLE "public"."variant_barcodes"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."variant_costs" (
  "variant_id"   uuid                     NOT NULL,
  "cost_price"   numeric(10,2)            NOT NULL DEFAULT 0,
  "opening_cost" numeric(10,2),
  "updated_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "variant_costs_cost_price_check" CHECK ((cost_price >= (0)::numeric)),
  CONSTRAINT "variant_costs_opening_cost_check" CHECK ((opening_cost >= (0)::numeric)),
  CONSTRAINT "variant_costs_pkey" PRIMARY KEY (variant_id)
);

ALTER TABLE "public"."variant_costs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."variant_option_values" (
  "variant_id"      uuid NOT NULL,
  "option_value_id" uuid NOT NULL,
  CONSTRAINT "variant_option_values_pkey" PRIMARY KEY (variant_id, option_value_id)
);

ALTER TABLE "public"."variant_option_values"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."wishlists" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "product_id" uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "wishlists_pkey" PRIMARY KEY (id),
  CONSTRAINT "wishlists_user_id_product_id_key" UNIQUE (user_id, product_id)
);

ALTER TABLE "public"."wishlists"
  ENABLE ROW LEVEL SECURITY;

CREATE TYPE "public"."order_status" AS ENUM (
  'pending',
  'phone_verified',
  'courier_assigned',
  'shipped',
  'delivered',
  'refused_at_delivery',
  'cancelled'
);

ALTER TABLE "public"."orders"
  ADD COLUMN "status" public.order_status NOT NULL DEFAULT 'pending'::public.order_status;

ALTER TABLE "public"."orders"
  ADD COLUMN "customer_name" text NOT NULL;

ALTER TABLE "public"."orders"
  ADD COLUMN "customer_phone" text NOT NULL;

ALTER TABLE "public"."orders"
  ADD COLUMN "delivery_address" text NOT NULL;

ALTER TABLE "public"."orders"
  ADD COLUMN "notes" text;

ALTER TABLE "public"."orders"
  ADD COLUMN "subtotal_azn" numeric(10,2) NOT NULL;

ALTER TABLE "public"."orders"
  ADD COLUMN "discount_azn" numeric(10,2) NOT NULL DEFAULT 0;

ALTER TABLE "public"."orders"
  ADD COLUMN "total_azn" numeric(10,2) NOT NULL;

ALTER TABLE "public"."orders"
  ADD COLUMN "coupon_id" uuid;

ALTER TABLE "public"."orders"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."orders"
  ADD COLUMN "updated_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."orders"
  ADD COLUMN "delivery_fee_azn" numeric(10,2);

CREATE TYPE "public"."stock_movement_reason" AS ENUM (
  'goods_receipt',
  'online_sale',
  'counter_sale',
  'customer_return',
  'return_to_supplier',
  'damage_write_off',
  'stocktake_correction',
  'manual_adjustment',
  'opening_balance',
  'assembly_consume',
  'assembly_produce'
);

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "reason" public.stock_movement_reason NOT NULL;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "reference_type" text;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "reference_id" text;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "actor_id" uuid;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "negative_stock_override" boolean NOT NULL DEFAULT false;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "note" text;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "posting_date" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "transaction_id" uuid;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "correlation_id" uuid;

ALTER TABLE "public"."stock_movements"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.chk_counter_sale_payments_sum()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_sale_id uuid;
  v_expected numeric(12,2);
  v_actual numeric(12,2);
  v_count integer;
BEGIN
  v_sale_id := COALESCE(NEW.sale_id, OLD.sale_id);

  SELECT total_amount INTO v_expected
  FROM public.counter_sales
  WHERE id = v_sale_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(sum(amount), 0), count(*) INTO v_actual, v_count
  FROM public.counter_sale_payments
  WHERE sale_id = v_sale_id;

  IF v_count = 0 OR v_actual <> v_expected THEN
    RAISE EXCEPTION 'Counter sale % payment sum (%) does not match sale total (%)',
      v_sale_id, v_actual, v_expected USING ERRCODE = 'ST027';
  END IF;

  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.chk_counter_sales_has_payments()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_actual numeric(12,2);
  v_count integer;
BEGIN
  SELECT COALESCE(sum(amount), 0), count(*) INTO v_actual, v_count
  FROM public.counter_sale_payments
  WHERE sale_id = NEW.id;

  IF v_count = 0 OR v_actual <> NEW.total_amount THEN
    RAISE EXCEPTION 'Counter sale % requires payment rows summing to total % (found % rows summing to %)',
      NEW.id, NEW.total_amount, v_count, v_actual USING ERRCODE = 'ST027';
  END IF;

  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.counter_sale_json (
  p_id uuid
)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  AS $function$
  SELECT jsonb_build_object(
    'id', cs.id,
    'sale_number', cs.sale_number,
    'status', cs.status,
    'needs_owner_reason', cs.needs_owner_reason,
    'total_amount', cs.total_amount,
    'total_mismatch', cs.total_mismatch,
    'lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'line_no', l.line_no,
        'price_mismatch', l.price_mismatch,
        'reservation_override', l.reservation_override,
        'posted_after_count', l.posted_after_count) ORDER BY l.line_no)
      FROM public.counter_sale_lines l WHERE l.sale_id = cs.id), '[]'::jsonb))
  FROM public.counter_sales cs WHERE cs.id = p_id;
$function$;

REVOKE ALL ON FUNCTION "public"."counter_sale_json"(uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.decrement_order_stock (
  p_order_id uuid,
  p_lines    jsonb,
  p_actor_id uuid  DEFAULT NULL::uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_line jsonb;
  v_variant_id uuid;
  v_qty numeric;
  v_reserved numeric;
  v_available numeric;
  v_allow_negative boolean := false;
  v_track_stock boolean;
  v_rec record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) elem
    WHERE COALESCE(
      (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (elem->>'variant_id')::uuid),
      (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (elem->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
    ) IS NULL
  ) THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  SELECT COALESCE(allow_negative_stock, false) INTO v_allow_negative
  FROM public.site_settings
  LIMIT 1;
  FOR v_rec IN
    WITH aggregated AS (
      SELECT
        COALESCE(
          (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (elem->>'variant_id')::uuid),
          (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (elem->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
        ) AS variant_id,
        SUM((elem->>'quantity')::numeric) AS req_qty
      FROM jsonb_array_elements(p_lines) elem
      GROUP BY 1
    )
    SELECT agg.variant_id, agg.req_qty, pv.on_hand, pv.track_stock
    FROM aggregated agg
    JOIN public.product_variants pv ON pv.id = agg.variant_id
    ORDER BY pv.id ASC
    FOR UPDATE OF pv
  LOOP
    IF v_rec.track_stock THEN
      SELECT COALESCE(SUM(quantity), 0) INTO v_reserved
      FROM public.reservations
      WHERE variant_id = v_rec.variant_id
        AND status = 'active'
        AND (expires_at IS NULL OR expires_at > now());
      v_available := v_rec.on_hand - v_reserved;
      IF NOT v_allow_negative AND v_available < v_rec.req_qty THEN
        RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
          v_rec.variant_id, GREATEST(0, v_available), v_rec.req_qty USING ERRCODE = 'ST014';
      END IF;
    END IF;
  END LOOP;
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_variant_id := COALESCE(
      (SELECT pv.id FROM public.product_variants pv WHERE pv.id = (v_line->>'variant_id')::uuid),
      (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = (v_line->>'variant_id')::uuid AND pv.is_default = true LIMIT 1)
    );
    v_qty := (v_line->>'quantity')::numeric;
    SELECT track_stock INTO v_track_stock FROM public.product_variants WHERE id = v_variant_id;
    IF v_track_stock THEN
      INSERT INTO public.stock_movements (
        variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
      ) VALUES (
        v_variant_id, -v_qty, 'online_sale', 'order', p_order_id::text, p_actor_id
      );
    END IF;
  END LOOP;
  FOR v_variant_id IN
    SELECT DISTINCT sm.variant_id FROM public.stock_movements sm
    WHERE sm.reference_type = 'order' AND sm.reference_id = p_order_id::text AND sm.posting_date = now()
  LOOP
    PERFORM public.recompute_variant_cost(v_variant_id, now());
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."decrement_order_stock"(uuid, jsonb, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.decrement_stock_safe (
  p_product_id   uuid,
  p_qty          numeric,
  p_actor_id     uuid    DEFAULT NULL::uuid,
  p_reference_id text    DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_variant_id uuid;
BEGIN
  SELECT id INTO v_variant_id FROM public.product_variants WHERE id = p_product_id;
  IF v_variant_id IS NULL THEN
    SELECT id INTO v_variant_id FROM public.product_variants WHERE product_id = p_product_id AND is_default = true LIMIT 1;
  END IF;

  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'Variant not found for identifier %', p_product_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
  ) VALUES (
    v_variant_id, -p_qty, 'online_sale', 'order', p_reference_id, p_actor_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_role_immutability()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
begin
  if new.role is distinct from old.role then
    if coalesce(
         nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role',
         ''
       ) = 'service_role'
       or current_user in ('service_role', 'postgres', 'supabase_admin') then
      return new;
    end if;
    raise exception 'role is immutable from the client'
      using errcode = '42501';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_an_admin_remains()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Admin role changes require READ COMMITTED isolation' USING ERRCODE = 'ST042';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('public.users.admin_count'));
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE role = 'admin') THEN
    RAISE EXCEPTION 'At least one admin must remain' USING ERRCODE = 'ST040';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.find_auth_user_by_phone (
  p_phone text
)
  RETURNS uuid
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  SELECT id FROM auth.users WHERE phone = p_phone LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION "public"."find_auth_user_by_phone"(text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.fn_update_search_text()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_product_id uuid;
  v_slug text;
  v_brand text;
  v_az_title text;
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    v_product_id := NEW.id;
    v_slug := NEW.slug;
    v_brand := NEW.brand;
  ELSIF TG_TABLE_NAME = 'product_translations' THEN
    v_product_id := NEW.product_id;
    SELECT slug, brand INTO v_slug, v_brand
    FROM public.products
    WHERE id = v_product_id;
  END IF;

  SELECT title INTO v_az_title
  FROM public.product_translations
  WHERE product_id = v_product_id AND lang_code = 'az';

  UPDATE public.products
  SET search_text = v_slug || ' ' || COALESCE(v_brand, '') || ' ' || COALESCE(v_az_title, '')
  WHERE id = v_product_id;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fulfil_reservation (
  p_reservation_id uuid,
  p_actor_id       uuid,
  p_final_payment  numeric DEFAULT 0
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_res public.reservations%ROWTYPE;
  v_new_paid numeric(10,2);
  v_shortfall numeric(10,2);
BEGIN
  -- 1. Lock reservation row FOR UPDATE
  SELECT * INTO v_res
  FROM public.reservations
  WHERE id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found: %', p_reservation_id USING ERRCODE = 'ST016';
  END IF;

  IF v_res.status <> 'active' THEN
    RAISE EXCEPTION 'Reservation % is already %; only active reservations can be fulfilled',
      p_reservation_id, v_res.status USING ERRCODE = 'ST017';
  END IF;

  -- 2. Apply final payment and verify full payment
  v_new_paid := v_res.paid_amount + COALESCE(p_final_payment, 0);

  IF v_new_paid <> v_res.agreed_price THEN
    v_shortfall := v_res.agreed_price - v_new_paid;
    RAISE EXCEPTION 'ST015: Shortfall of % AZN: total paid % does not equal agreed price %',
      v_shortfall, v_new_paid, v_res.agreed_price USING ERRCODE = 'ST015';
  END IF;

  -- 3. Set reservation to fulfilled BEFORE inserting movement (C6 invariant)
  UPDATE public.reservations
  SET status = 'fulfilled',
      paid_amount = v_new_paid,
      fulfilled_by = p_actor_id,
      fulfilled_at = now(),
      updated_at = now()
  WHERE id = p_reservation_id
  RETURNING * INTO v_res;

  -- 4. Insert physical inventory exit (counter_sale)
  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id
  ) VALUES (
    v_res.variant_id,
    -v_res.quantity,
    'counter_sale',
    'reservation',
    p_reservation_id::text,
    p_actor_id
  );

  -- Keep the cost projection current, as post_goods_receipt does.
  PERFORM public.recompute_variant_cost(v_res.variant_id, now());

  RETURN to_jsonb(v_res);
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fulfil_reservation"(uuid, uuid, numeric) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.get_dead_stock_signals (
  p_days integer DEFAULT 90
)
  RETURNS TABLE (
    variant_id               uuid,
    product_id               uuid,
    product_title            text,
    variant_sku              text,
    barcode                  text,
    unit_of_measure          text,
    on_hand                  numeric,
    days_since_last_sale     integer,
    days_since_first_receipt integer,
    unit_cost                numeric,
    capital_tied_up          numeric
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
BEGIN
  RETURN QUERY
  WITH first_receipts AS (
    SELECT sm.variant_id, MIN(sm.posting_date) AS first_received
    FROM public.stock_movements sm
    GROUP BY sm.variant_id
  ),
  trailing_sales AS (
    SELECT
      sub.variant_id,
      SUM(sub.tx_units) AS net_units,
      MAX(sub.tx_sale_date) AS last_sale_date
    FROM (
      SELECT
        sm.variant_id,
        COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
        -SUM(sm.quantity_delta) AS tx_units,
        MAX(CASE WHEN sm.reason IN ('online_sale', 'counter_sale') AND sm.quantity_delta < 0 THEN sm.posting_date END) AS tx_sale_date
      FROM public.stock_movements sm
      WHERE (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
        AND sm.posting_date >= now() - (p_days || ' days')::interval
      GROUP BY sm.variant_id, COALESCE(sm.transaction_id::text, sm.reference_id)
      HAVING -SUM(sm.quantity_delta) > 0
    ) sub
    GROUP BY sub.variant_id
  ),
  lifetime_last_sale AS (
    SELECT
      sub.variant_id,
      MAX(sub.tx_sale_date) AS last_sale_date
    FROM (
      SELECT
        sm.variant_id,
        COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
        -SUM(sm.quantity_delta) AS tx_units,
        MAX(CASE WHEN sm.reason IN ('online_sale', 'counter_sale') AND sm.quantity_delta < 0 THEN sm.posting_date END) AS tx_sale_date
      FROM public.stock_movements sm
      WHERE (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
      GROUP BY sm.variant_id, COALESCE(sm.transaction_id::text, sm.reference_id)
      HAVING -SUM(sm.quantity_delta) > 0
    ) sub
    GROUP BY sub.variant_id
  )
  SELECT
    pv.id,
    pv.product_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = pv.product_id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    pv.sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = pv.id ORDER BY vb.created_at LIMIT 1),
    pv.unit_of_measure,
    pv.on_hand,
    CASE
      WHEN lls.last_sale_date IS NOT NULL THEN
        GREATEST(0, EXTRACT(DAY FROM now() - lls.last_sale_date)::integer)
      ELSE
        GREATEST(0, EXTRACT(DAY FROM now() - fr.first_received)::integer)
    END AS days_since_last_sale,
    GREATEST(0, EXTRACT(DAY FROM now() - fr.first_received)::integer) AS days_since_first_receipt,
    COALESCE(vc.cost_price, vc.opening_cost, 0)::numeric(10,2) AS unit_cost,
    ROUND(pv.on_hand * COALESCE(vc.cost_price, vc.opening_cost, 0), 2)::numeric(12,2) AS capital_tied_up
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN first_receipts fr ON fr.variant_id = pv.id
  LEFT JOIN trailing_sales ts ON ts.variant_id = pv.id
  LEFT JOIN lifetime_last_sale lls ON lls.variant_id = pv.id
  LEFT JOIN public.variant_costs vc ON vc.variant_id = pv.id
  WHERE pv.track_stock = true
    AND pv.on_hand > 0
    AND fr.first_received <= now() - (p_days || ' days')::interval
    AND COALESCE(ts.net_units, 0) <= 0
  ORDER BY capital_tied_up DESC, days_since_last_sale DESC;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_dead_stock_signals"(integer) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.get_low_stock_signals (
  p_search text DEFAULT NULL::text,
  p_status text DEFAULT NULL::text
)
  RETURNS TABLE (
    variant_id         uuid,
    product_id         uuid,
    product_title      text,
    variant_sku        text,
    barcode            text,
    unit_of_measure    text,
    on_hand            numeric,
    reserved_quantity  numeric,
    available_quantity numeric,
    threshold          numeric,
    status             text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_global_threshold numeric;
BEGIN
  SELECT NULLIF(ss.value, '')::numeric INTO v_global_threshold
  FROM public.store_settings ss WHERE ss.key = 'low_stock_threshold';
  v_global_threshold := COALESCE(v_global_threshold, 10);
  RETURN QUERY
  WITH variant_avail AS (
    SELECT
      pv.id AS v_id,
      pv.product_id AS p_id,
      pv.sku AS v_sku,
      pv.unit_of_measure AS v_uom,
      pv.on_hand AS v_on_hand,
      COALESCE(r.reserved, 0)::numeric(12,3) AS v_reserved,
      GREATEST(0, pv.on_hand - COALESCE(r.reserved, 0))::numeric(12,3) AS v_available,
      COALESCE(pv.low_stock_threshold, v_global_threshold) AS v_thresh
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.status = 'active' AND (res.expires_at IS NULL OR res.expires_at > now())
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
  )
  SELECT
    va.v_id,
    va.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = va.p_id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    va.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = va.v_id ORDER BY vb.created_at LIMIT 1),
    va.v_uom,
    va.v_on_hand,
    va.v_reserved,
    va.v_available,
    va.v_thresh,
    CASE WHEN va.v_available <= 0 THEN 'out' ELSE 'low' END AS status
  FROM variant_avail va
  WHERE va.v_available <= va.v_thresh
    AND (p_status IS NULL
         OR (p_status = 'out' AND va.v_available <= 0)
         OR (p_status = 'low' AND va.v_available > 0))
    AND (p_search IS NULL OR char_length(trim(p_search)) = 0
         OR va.v_sku ILIKE '%' || trim(p_search) || '%'
         OR EXISTS (
              SELECT 1 FROM public.product_translations pt
              WHERE pt.product_id = va.p_id AND pt.title ILIKE '%' || trim(p_search) || '%'
            )
         OR EXISTS (
              SELECT 1 FROM public.variant_barcodes vb
              WHERE vb.variant_id = va.v_id AND vb.barcode ILIKE '%' || trim(p_search) || '%'
            ))
  ORDER BY (va.v_available <= 0) DESC, va.v_available ASC;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_low_stock_signals"(text, text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.get_margin_report (
  p_start_date  timestamp with time zone,
  p_end_date    timestamp with time zone,
  p_category_id uuid                     DEFAULT NULL::uuid
)
  RETURNS TABLE (
    variant_id         uuid,
    sku                text,
    product_id         uuid,
    product_title      text,
    category_id        uuid,
    category_name      text,
    revenue            numeric,
    cogs               numeric,
    gross_margin       numeric,
    margin_percent     numeric,
    units_sold         numeric,
    unpriced_units_out numeric
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
BEGIN
  RETURN QUERY
  WITH movement_sales AS (
    SELECT
      sm.id AS movement_id, sm.variant_id, sm.quantity_delta, sm.reason,
      sm.reference_type, sm.reference_id, sm.transaction_id,
      smc.total_cost AS cogs_total
    FROM public.stock_movements sm
    JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE sm.posting_date >= p_start_date AND sm.posting_date < p_end_date
      AND sm.reason IN ('online_sale', 'counter_sale', 'customer_return')
  ),
  order_variant_unit_prices AS (
    SELECT oi.order_id, oi.variant_id,
           SUM(oi.line_total)::numeric / NULLIF(SUM(oi.quantity), 0) AS weighted_unit_price
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE o.status NOT IN ('cancelled', 'refused_at_delivery')
    GROUP BY oi.order_id, oi.variant_id
  ),
  counter_line_prices AS (
    SELECT l.sale_id, l.variant_id, SUM(l.net_line_total) AS net_total, SUM(l.quantity) AS qty
    FROM public.counter_sale_lines l
    JOIN public.counter_sales cs ON cs.id = l.sale_id AND cs.status IN ('posted', 'voided')
    GROUP BY l.sale_id, l.variant_id
  ),
  movement_revenue AS (
    SELECT
      ms.variant_id, ms.quantity_delta, ms.reason, ms.cogs_total,
      (ms.reference_type IN ('counter_sale', 'reservation')) AS is_signed,
      CASE
        WHEN ms.reference_type = 'order' THEN ovup.weighted_unit_price IS NOT NULL
        WHEN ms.reference_type = 'counter_sale' THEN clp.qty IS NOT NULL
        WHEN ms.reference_type = 'reservation' THEN r.id IS NOT NULL
        ELSE false
      END AS is_priced,
      CASE
        WHEN ms.reason IN ('online_sale', 'counter_sale') AND ms.reference_type = 'order' THEN
          COALESCE(ovup.weighted_unit_price * ABS(ms.quantity_delta), 0)
        WHEN ms.reason = 'customer_return' AND ms.reference_type = 'order' THEN
          -COALESCE(ovup.weighted_unit_price * ABS(ms.quantity_delta), 0)
        WHEN ms.reference_type = 'counter_sale' THEN
          COALESCE(ROUND(-ms.quantity_delta * clp.net_total / NULLIF(clp.qty, 0), 2), 0)
        WHEN ms.reference_type = 'reservation' THEN
          COALESCE(SIGN(-ms.quantity_delta) * r.agreed_price, 0)
        ELSE 0
      END AS revenue_amount
    FROM movement_sales ms
    LEFT JOIN order_variant_unit_prices ovup
      ON ovup.order_id = CASE WHEN ms.reference_type = 'order' THEN ms.reference_id::uuid END
     AND ovup.variant_id = ms.variant_id
    LEFT JOIN counter_line_prices clp
      ON ms.reference_type = 'counter_sale'
     AND clp.sale_id = ms.transaction_id
     AND clp.variant_id = ms.variant_id
    LEFT JOIN public.reservations r
      ON r.id = CASE WHEN ms.reference_type = 'reservation' THEN ms.reference_id::uuid END
  ),
  non_tracked_lines AS (
    SELECT
      l.variant_id,
      l.quantity::numeric AS units,
      l.net_line_total::numeric AS revenue
    FROM public.counter_sale_lines l
    JOIN public.counter_sales cs ON cs.id = l.sale_id
    JOIN public.product_variants pv ON pv.id = l.variant_id
    WHERE cs.status = 'posted'
      AND cs.posting_date >= p_start_date AND cs.posting_date < p_end_date
      AND pv.track_stock = false
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements sm
        WHERE sm.transaction_id = cs.id
          AND sm.variant_id = l.variant_id
      )
    UNION ALL
    SELECT
      oi.variant_id,
      oi.quantity::numeric AS units,
      oi.line_total::numeric AS revenue
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.product_variants pv ON pv.id = oi.variant_id
    WHERE o.status NOT IN ('cancelled', 'refused_at_delivery')
      AND o.created_at >= p_start_date AND o.created_at < p_end_date
      AND pv.track_stock = false
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements sm
        WHERE sm.reference_type = 'order'
          AND sm.reference_id = o.id::text
          AND sm.variant_id = oi.variant_id
      )
  ),
  aggregated_metrics AS (
    SELECT
      combined.variant_id,
      SUM(combined.net_units_sold) AS net_units_sold,
      SUM(combined.total_cogs) AS total_cogs,
      SUM(combined.total_revenue) AS total_revenue,
      SUM(combined.unpriced_units_out) AS unpriced_units_out
    FROM (
      SELECT
        mr.variant_id,
        CASE WHEN mr.is_priced THEN -mr.quantity_delta ELSE 0 END AS net_units_sold,
        CASE
          WHEN NOT mr.is_priced THEN 0
          WHEN mr.is_signed THEN -SIGN(mr.quantity_delta) * mr.cogs_total
          WHEN mr.reason IN ('online_sale', 'counter_sale') THEN mr.cogs_total
          WHEN mr.reason = 'customer_return' THEN -mr.cogs_total
          ELSE 0
        END AS total_cogs,
        CASE WHEN mr.is_priced THEN mr.revenue_amount ELSE 0 END AS total_revenue,
        CASE
          WHEN NOT mr.is_priced AND mr.reason IN ('online_sale', 'counter_sale') THEN -mr.quantity_delta
          ELSE 0
        END AS unpriced_units_out
      FROM movement_revenue mr
      UNION ALL
      SELECT
        ntl.variant_id,
        ntl.units AS net_units_sold,
        0::numeric AS total_cogs,
        ntl.revenue AS total_revenue,
        0::numeric AS unpriced_units_out
      FROM non_tracked_lines ntl
    ) combined
    GROUP BY combined.variant_id
  )
  SELECT
    pv.id, pv.sku, p.id,
    (SELECT pt.title FROM public.product_translations pt
      WHERE pt.product_id = p.id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    pc.category_id,
    (SELECT ct.title FROM public.category_translations ct
      WHERE ct.category_id = pc.category_id ORDER BY (ct.lang_code = 'az') DESC, ct.lang_code LIMIT 1),
    COALESCE(am.total_revenue, 0),
    COALESCE(am.total_cogs, 0),
    COALESCE(am.total_revenue, 0) - COALESCE(am.total_cogs, 0),
    CASE WHEN COALESCE(am.total_revenue, 0) > 0
      THEN ROUND(((COALESCE(am.total_revenue, 0) - COALESCE(am.total_cogs, 0)) / am.total_revenue) * 100, 2)
      ELSE 0 END,
    COALESCE(am.net_units_sold, 0),
    COALESCE(am.unpriced_units_out, 0)
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  LEFT JOIN LATERAL (
    SELECT x.category_id FROM public.product_categories x
    WHERE x.product_id = p.id AND (p_category_id IS NULL OR x.category_id = p_category_id)
    ORDER BY x.category_id LIMIT 1
  ) pc ON true
  LEFT JOIN aggregated_metrics am ON am.variant_id = pv.id
  WHERE (p_category_id IS NULL OR pc.category_id IS NOT NULL)
    AND ((am.net_units_sold IS NOT NULL AND am.net_units_sold <> 0)
      OR (am.total_revenue IS NOT NULL AND am.total_revenue <> 0)
      OR (am.unpriced_units_out IS NOT NULL AND am.unpriced_units_out <> 0))
  ORDER BY 9 DESC;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_margin_report"(timestamp WITH time zone, timestamp WITH time zone, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.get_reorder_suggestions (
  p_window_days integer DEFAULT 28,
  p_target_days integer DEFAULT 60,
  p_min_sales   integer DEFAULT 3
)
  RETURNS TABLE (
    variant_id         uuid,
    product_id         uuid,
    product_title      text,
    variant_sku        text,
    barcode            text,
    unit_of_measure    text,
    supplier_id        uuid,
    supplier_name      text,
    supplier_contact   text,
    on_hand            numeric,
    reserved_quantity  numeric,
    available_quantity numeric,
    units_sold_window  numeric,
    sales_count        integer,
    velocity           numeric,
    days_of_cover      numeric,
    suggested_qty      numeric,
    has_enough_data    boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
BEGIN
  RETURN QUERY
  WITH tx_net AS (
    SELECT
      sm.variant_id,
      COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
      -SUM(sm.quantity_delta) AS tx_units
    FROM public.stock_movements sm
    WHERE (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
    GROUP BY sm.variant_id, COALESCE(sm.transaction_id::text, sm.reference_id)
    HAVING -SUM(sm.quantity_delta) > 0
  ),
  sales_movements AS (
    SELECT
      tn.variant_id,
      SUM(tn.tx_units) AS net_sold,
      COUNT(DISTINCT tn.tx_id)::integer AS tx_count
    FROM tx_net tn
    GROUP BY tn.variant_id
  ),
  pending_needs_owner AS (
    SELECT
      csl.variant_id,
      SUM(csl.quantity) AS pending_sold,
      COUNT(DISTINCT cs.id)::integer AS pending_tx_count
    FROM public.counter_sale_lines csl
    JOIN public.counter_sales cs ON cs.id = csl.sale_id
    WHERE cs.status = 'needs_owner'
      AND cs.sold_at >= now() - (p_window_days || ' days')::interval
    GROUP BY csl.variant_id
  ),
  variant_sales AS (
    SELECT
      pv.id AS v_id,
      COALESCE(sm.net_sold, 0) + COALESCE(pno.pending_sold, 0) AS total_sold,
      COALESCE(sm.tx_count, 0) + COALESCE(pno.pending_tx_count, 0) AS total_tx
    FROM public.product_variants pv
    LEFT JOIN sales_movements sm ON sm.variant_id = pv.id
    LEFT JOIN pending_needs_owner pno ON pno.variant_id = pv.id
    WHERE pv.track_stock = true
  ),
  recent_suppliers AS (
    SELECT DISTINCT ON (grl.variant_id)
      grl.variant_id,
      gr.supplier_id,
      s.name AS sup_name,
      s.contact_info AS sup_contact
    FROM public.goods_receipt_lines grl
    JOIN public.goods_receipts gr ON gr.id = grl.receipt_id
    LEFT JOIN public.suppliers s ON s.id = gr.supplier_id
    WHERE gr.status = 'posted'
    ORDER BY grl.variant_id, gr.posting_date DESC
  ),
  calculated AS (
    SELECT
      pv.id AS v_id,
      pv.product_id AS p_id,
      pv.sku AS v_sku,
      pv.unit_of_measure AS v_uom,
      pv.on_hand AS v_on_hand,
      COALESCE(r.reserved, 0)::numeric(12,3) AS v_reserved,
      (pv.on_hand - COALESCE(r.reserved, 0))::numeric(12,3) AS v_available,
      vs.total_sold AS v_sold,
      vs.total_tx AS v_sales_count,
      ROUND(vs.total_sold::numeric / p_window_days::numeric, 4) AS v_velocity,
      rs.supplier_id AS sup_id,
      rs.sup_name AS sup_name,
      rs.sup_contact AS sup_contact
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    JOIN variant_sales vs ON vs.v_id = pv.id
    LEFT JOIN recent_suppliers rs ON rs.variant_id = pv.id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.status = 'active' AND (res.expires_at IS NULL OR res.expires_at > now())
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
      AND vs.total_sold > 0
  )
  SELECT
    c.v_id,
    c.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = c.p_id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    c.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = c.v_id ORDER BY vb.created_at LIMIT 1),
    c.v_uom,
    c.sup_id,
    c.sup_name,
    c.sup_contact,
    c.v_on_hand,
    c.v_reserved,
    c.v_available,
    c.v_sold,
    c.v_sales_count,
    c.v_velocity,
    CASE WHEN c.v_velocity > 0 THEN ROUND(GREATEST(0, c.v_available) / c.v_velocity, 1) ELSE NULL END,
    CASE
      WHEN c.v_sales_count >= p_min_sales THEN
        GREATEST(0, CEIL(p_target_days * c.v_velocity - c.v_available))
      ELSE NULL
    END,
    (c.v_sales_count >= p_min_sales)
  FROM calculated c
  WHERE c.v_velocity > 0
    AND (c.v_available <= 0 OR (c.v_available / c.v_velocity) < p_target_days)
  ORDER BY c.sup_name ASC NULLS LAST, (c.v_sales_count >= p_min_sales) DESC, c.v_available ASC;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_reorder_suggestions"(integer, integer, integer) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
begin
  insert into public.users (id, phone, email, full_name, role)
  values (
    new.id,
    new.phone,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', null),
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.increment_stock (
  p_product_id   uuid,
  p_qty          numeric,
  p_actor_id     uuid    DEFAULT NULL::uuid,
  p_reference_id text    DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_variant_id uuid;
BEGIN
  SELECT id INTO v_variant_id FROM public.product_variants WHERE id = p_product_id;
  IF v_variant_id IS NULL THEN
    SELECT id INTO v_variant_id FROM public.product_variants WHERE product_id = p_product_id AND is_default = true LIMIT 1;
  END IF;

  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'Variant not found for identifier %', p_product_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, actor_id
  ) VALUES (
    v_variant_id, p_qty, 'customer_return', 'order', p_reference_id, p_actor_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (
    select 1 from public.users
    where id = auth.uid() and role = 'admin'
  )
$function$;

CREATE OR REPLACE FUNCTION public.orders_compute_total()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  NEW.total_azn := NEW.subtotal_azn - NEW.discount_azn
    + CASE WHEN NEW.delivery_fee_azn IS NULL THEN 0 ELSE NEW.delivery_fee_azn END;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.post_counter_sale (
  p_sale         jsonb,
  p_payload_hash text,
  p_session_user uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_id uuid := (p_sale->>'id')::uuid;
  v_existing_hash text;
  v_posting timestamptz := now();
  v_total numeric(12,2) := (p_sale->>'total_amount')::numeric;
  v_inserted integer;
  v_wanted integer;
  v_locked integer;
  v_var record;
BEGIN
  SELECT payload_hash INTO v_existing_hash FROM public.counter_sales WHERE id = v_id;
  IF FOUND THEN
    IF v_existing_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'Counter sale % already exists with a different payload', v_id USING ERRCODE = 'ST020';
    END IF;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', true);
  END IF;
  IF jsonb_array_length(COALESCE(p_sale->'lines', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'A counter sale needs at least one line' USING ERRCODE = 'ST024';
  END IF;
  SELECT count(DISTINCT (l->>'variant_id')::uuid) INTO v_wanted
  FROM jsonb_array_elements(p_sale->'lines') l;
  WITH locked AS (
    SELECT pv.id FROM public.product_variants pv
    WHERE pv.id IN (SELECT (l->>'variant_id')::uuid FROM jsonb_array_elements(p_sale->'lines') l)
    ORDER BY pv.id
    FOR UPDATE
  )
  SELECT count(*) INTO v_locked FROM locked;
  IF v_locked <> v_wanted THEN
    RAISE EXCEPTION 'Variant not found' USING ERRCODE = 'ST002';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_sale->'lines') l WHERE (l->>'net_line_total')::numeric < 0)
     OR (SELECT sum((l->>'net_line_total')::numeric) FROM jsonb_array_elements(p_sale->'lines') l) <> v_total THEN
    RAISE EXCEPTION 'Line totals do not sum to the sale total %', v_total USING ERRCODE = 'ST023';
  END IF;
  INSERT INTO public.counter_sales (
    id, payload_hash, sold_at, posting_date, payment_method, bundle_discount, owner_discount,
    total_amount, displayed_total, total_mismatch, note, cashier_id, posted_by, status
  ) VALUES (
    v_id, p_payload_hash, (p_sale->>'sold_at')::timestamptz, v_posting, p_sale->>'payment_method',
    COALESCE((p_sale->>'bundle_discount')::numeric, 0), COALESCE((p_sale->>'owner_discount')::numeric, 0),
    v_total, (p_sale->>'displayed_total')::numeric, (p_sale->>'displayed_total')::numeric <> v_total,
    NULLIF(trim(p_sale->>'note'), ''), p_session_user, p_session_user, 'posted'
  )
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    SELECT payload_hash INTO v_existing_hash FROM public.counter_sales WHERE id = v_id;
    IF v_existing_hash <> p_payload_hash THEN
      RAISE EXCEPTION 'Counter sale % already exists with a different payload', v_id USING ERRCODE = 'ST020';
    END IF;
    RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', true);
  END IF;
  INSERT INTO public.counter_sale_payments (sale_id, method, amount, created_at)
  VALUES (v_id, p_sale->>'payment_method', v_total, v_posting);
  INSERT INTO public.counter_sale_lines (
    sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, bundle_id,
    net_line_total, price_mismatch, reservation_override
  )
  SELECT
    v_id, l.line_no, l.variant_id, l.quantity, pv.price, l.charged_unit_price, l.bundle_id,
    l.net_line_total,
    l.charged_unit_price <> pv.price,
    COALESCE(r.reserved, 0) > 0 AND pv.on_hand - COALESCE(r.reserved, 0) - s.sale_qty < 0
  FROM jsonb_to_recordset(p_sale->'lines') AS l(
    line_no integer, variant_id uuid, quantity integer, charged_unit_price numeric,
    bundle_id uuid, net_line_total numeric)
  JOIN public.product_variants pv ON pv.id = l.variant_id
  JOIN (
    SELECT (x->>'variant_id')::uuid AS variant_id, sum((x->>'quantity')::integer) AS sale_qty
    FROM jsonb_array_elements(p_sale->'lines') x GROUP BY 1
  ) s ON s.variant_id = l.variant_id
  LEFT JOIN (
    SELECT variant_id, sum(quantity) AS reserved FROM public.reservations
    WHERE status = 'active' AND (expires_at IS NULL OR expires_at > now())
    GROUP BY variant_id
  ) r ON r.variant_id = l.variant_id;
  BEGIN
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
    )
    SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', v_id::text, v_id, v_posting, p_session_user
    FROM public.counter_sale_lines csl
    JOIN public.product_variants pv ON pv.id = csl.variant_id
    WHERE csl.sale_id = v_id AND pv.track_stock = true
    ORDER BY csl.line_no;
    FOR v_var IN
      SELECT DISTINCT csl.variant_id
      FROM public.counter_sale_lines csl
      JOIN public.product_variants pv ON pv.id = csl.variant_id
      WHERE csl.sale_id = v_id AND pv.track_stock = true
      ORDER BY 1
    LOOP
      PERFORM public.recompute_variant_cost(v_var.variant_id, v_posting);
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'ST001' THEN
    UPDATE public.counter_sales SET status = 'needs_owner', needs_owner_reason = 'on_hand' WHERE id = v_id;
  END;
  RETURN public.counter_sale_json(v_id) || jsonb_build_object('replayed', false);
END;
$function$;

REVOKE ALL ON FUNCTION "public"."post_counter_sale"(jsonb, text, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.post_goods_receipt (
  p_receipt_id uuid,
  p_actor_id   uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_receipt record;
  v_tx_id uuid := gen_random_uuid();
  v_var record;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor ID is required to attribute movements' USING ERRCODE = 'ST007';
  END IF;

  SELECT * INTO v_receipt
  FROM public.goods_receipts
  WHERE id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;

  IF v_receipt.status <> 'draft' THEN
    RAISE EXCEPTION 'Receipt % is already % and cannot be posted', p_receipt_id, v_receipt.status
      USING ERRCODE = 'ST003';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.goods_receipt_lines WHERE receipt_id = p_receipt_id) THEN
    RAISE EXCEPTION 'Cannot post receipt %: no line items exist', p_receipt_id USING ERRCODE = 'ST004';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.goods_receipt_lines grl
    LEFT JOIN public.goods_receipt_line_costs grlc ON grlc.line_id = grl.id
    WHERE grl.receipt_id = p_receipt_id AND (grlc.unit_cost IS NULL OR grlc.unit_cost < 0)
  ) THEN
    RAISE EXCEPTION 'Cannot post receipt %: every line must carry a non-negative unit cost', p_receipt_id
      USING ERRCODE = 'ST005';
  END IF;

  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id,
    note,
    posting_date,
    transaction_id
  )
  SELECT
    grl.variant_id,
    grl.quantity,
    'goods_receipt'::stock_movement_reason,
    'goods_receipt_line',
    grl.id::text,
    p_actor_id,
    COALESCE(v_receipt.note, 'Goods receipt ' || v_receipt.receipt_number),
    v_receipt.posting_date,
    v_tx_id
  FROM public.goods_receipt_lines grl
  WHERE grl.receipt_id = p_receipt_id
  ORDER BY grl.sort_order ASC, grl.id ASC;

  FOR v_var IN (
    SELECT DISTINCT variant_id 
    FROM public.goods_receipt_lines 
    WHERE receipt_id = p_receipt_id
  ) LOOP
    PERFORM public.recompute_variant_cost(v_var.variant_id, v_receipt.posting_date);
  END LOOP;

  UPDATE public.goods_receipts
  SET status = 'posted',
      transaction_id = v_tx_id,
      posted_by = p_actor_id,
      posted_at = now(),
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."post_goods_receipt"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.post_pending_counter_sale (
  p_id           uuid,
  p_session_user uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
  v_var record;
BEGIN
  SELECT status, posting_date INTO v_status, v_posting
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Counter sale % is %; only needs_owner sales can be posted', p_id, v_status
      USING ERRCODE = 'ST025';
  END IF;
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT variant_id FROM public.counter_sale_lines WHERE sale_id = p_id)
  ORDER BY pv.id
  FOR UPDATE;
  INSERT INTO public.stock_movements (
    variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id, posting_date, actor_id
  )
  SELECT csl.variant_id, -csl.quantity, 'counter_sale', 'counter_sale', p_id::text, p_id, v_posting, p_session_user
  FROM public.counter_sale_lines csl
  JOIN public.product_variants pv ON pv.id = csl.variant_id
  WHERE csl.sale_id = p_id AND pv.track_stock = true
  ORDER BY csl.line_no;
  FOR v_var IN
    SELECT DISTINCT csl.variant_id
    FROM public.counter_sale_lines csl
    JOIN public.product_variants pv ON pv.id = csl.variant_id
    WHERE csl.sale_id = p_id AND pv.track_stock = true
    ORDER BY 1
  LOOP
    PERFORM public.recompute_variant_cost(v_var.variant_id, v_posting);
  END LOOP;
  UPDATE public.counter_sale_lines l
  SET posted_after_count = EXISTS (
    SELECT 1 FROM public.stocktake_line_snapshots s
    JOIN public.stocktake_lines sl ON sl.id = s.line_id
    JOIN public.stocktakes st ON st.id = sl.stocktake_id AND st.status <> 'cancelled'
    WHERE sl.variant_id = l.variant_id AND s.captured_at > v_posting)
  WHERE l.sale_id = p_id;
  UPDATE public.counter_sales
  SET status = 'posted', resolved_by = p_session_user, resolved_at = now()
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
END;
$function$;

REVOKE ALL ON FUNCTION "public"."post_pending_counter_sale"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.post_stocktake (
  p_stocktake_id uuid,
  p_actor_id     uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_st record;
  v_tx_id uuid := gen_random_uuid();
  v_var record;
  v_unresolved_count integer;
  v_missing_snap_variant uuid;
  v_override_no_line_variant uuid;
  v_stale_variant uuid;
  v_effective_posting timestamptz;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor ID is required for stocktake posting' USING ERRCODE = 'ST007';
  END IF;

  -- 1. Exclusively lock the stocktake header row
  SELECT * INTO v_st
  FROM public.stocktakes
  WHERE id = p_stocktake_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stocktake not found: %', p_stocktake_id USING ERRCODE = 'P0002';
  END IF;

  IF v_st.status <> 'draft' THEN
    RAISE EXCEPTION 'Stocktake % is already % and cannot be posted', p_stocktake_id, v_st.status
      USING ERRCODE = 'ST003';
  END IF;

  -- 2. Verify lines exist
  IF NOT EXISTS (SELECT 1 FROM public.stocktake_lines WHERE stocktake_id = p_stocktake_id) THEN
    RAISE EXCEPTION 'Cannot post stocktake %: no lines have been entered', p_stocktake_id
      USING ERRCODE = 'ST004';
  END IF;

  v_effective_posting := COALESCE(v_st.posting_date, now());

  -- 3. R2 Guard: posting_date cannot be earlier than any contributing line snapshot
  -- Evaluated only when an explicit business posting_date was supplied by owner
  IF v_st.posting_date IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.stocktake_lines stl
    JOIN public.stocktake_line_snapshots stls ON stls.line_id = stl.id
    WHERE stl.stocktake_id = p_stocktake_id
      AND v_st.posting_date < stls.captured_at
  ) THEN
    RAISE EXCEPTION 'Stocktake posting_date (%) cannot be earlier than contributing line observations',
      v_st.posting_date USING ERRCODE = 'ST010';
  END IF;

  -- 4. R3 Guard: Verify multi-counter duplicates without distinct locations are resolved
  WITH variant_scans AS (
    SELECT
      variant_id,
      COUNT(*) AS total_scans,
      COUNT(location_note) AS non_null_locations,
      COUNT(DISTINCT NULLIF(TRIM(location_note), '')) AS distinct_locations
    FROM public.stocktake_lines
    WHERE stocktake_id = p_stocktake_id
    GROUP BY variant_id
    HAVING COUNT(*) > 1
  ),
  unresolved_suspicious AS (
    SELECT vs.variant_id
    FROM variant_scans vs
    LEFT JOIN public.stocktake_resolutions sr 
      ON sr.stocktake_id = p_stocktake_id AND sr.variant_id = vs.variant_id
    WHERE sr.variant_id IS NULL
      AND (vs.total_scans <> vs.non_null_locations OR vs.total_scans <> vs.distinct_locations)
  )
  SELECT COUNT(*) INTO v_unresolved_count FROM unresolved_suspicious;

  IF v_unresolved_count > 0 THEN
    RAISE EXCEPTION 'Cannot post stocktake %: % variants have conflicting scans requiring resolution',
      p_stocktake_id, v_unresolved_count USING ERRCODE = 'ST009';
  END IF;

  -- 4b. Guard: Verify resolutions are not stale (A4, F4)
  SELECT sr.variant_id INTO v_stale_variant
  FROM public.stocktake_resolutions sr
  LEFT JOIN (
    SELECT
      variant_id,
      COUNT(*) AS current_line_count,
      MAX(GREATEST(created_at, updated_at)) AS current_latest_line_at
    FROM public.stocktake_lines
    WHERE stocktake_id = p_stocktake_id
    GROUP BY variant_id
  ) cur ON cur.variant_id = sr.variant_id
  WHERE sr.stocktake_id = p_stocktake_id
    AND (
      COALESCE(cur.current_line_count, 0) <> sr.resolved_line_count
      OR cur.current_latest_line_at > sr.resolved_latest_line_at
    )
  LIMIT 1;

  IF v_stale_variant IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: resolution for variant % is stale - lines changed after it was recorded',
      p_stocktake_id, v_stale_variant USING ERRCODE = 'ST011';
  END IF;

  -- 5. If opening count, apply entered opening costs to variant_costs carrier
  IF v_st.is_opening_count THEN
    INSERT INTO public.variant_costs (variant_id, opening_cost, cost_price, updated_at)
    SELECT soc.variant_id, soc.opening_unit_cost, soc.opening_unit_cost, now()
    FROM public.stocktake_opening_costs soc
    WHERE soc.stocktake_id = p_stocktake_id
    ON CONFLICT (variant_id) DO UPDATE SET
      opening_cost = EXCLUDED.opening_cost,
      cost_price = EXCLUDED.opening_cost,
      updated_at = now();
  END IF;

  -- 5b. Guard: override resolution must specify chosen_line_id (F2)
  SELECT sr.variant_id INTO v_override_no_line_variant
  FROM public.stocktake_resolutions sr
  WHERE sr.stocktake_id = p_stocktake_id
    AND sr.resolution_type = 'override'
    AND sr.chosen_line_id IS NULL
  LIMIT 1;

  IF v_override_no_line_variant IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: variant % has override resolution with no chosen line',
      p_stocktake_id, v_override_no_line_variant USING ERRCODE = 'ST013';
  END IF;

  -- 6. Atomically compute reconciled count & snapshot delta (R5, F2)
  -- Pre-flight check: verify every reconciled variant has an authoritative system snapshot
  SELECT vs.variant_id INTO v_missing_snap_variant
  FROM (
    SELECT DISTINCT variant_id
    FROM public.stocktake_lines
    WHERE stocktake_id = p_stocktake_id
  ) vs
  LEFT JOIN public.stocktake_resolutions sr
    ON sr.stocktake_id = p_stocktake_id AND sr.variant_id = vs.variant_id
  LEFT JOIN LATERAL (
    SELECT stls.snapshot_on_hand
    FROM public.stocktake_line_snapshots stls
    WHERE stls.line_id = sr.chosen_line_id
  ) override_snap ON sr.resolution_type = 'override'
  LEFT JOIN LATERAL (
    SELECT stls.snapshot_on_hand
    FROM public.stocktake_lines stl
    JOIN public.stocktake_line_snapshots stls ON stls.line_id = stl.id
    WHERE stl.stocktake_id = p_stocktake_id AND stl.variant_id = vs.variant_id
    ORDER BY stl.created_at DESC
    LIMIT 1
  ) latest_snap ON (sr.resolution_type IS NULL OR sr.resolution_type <> 'override')
  WHERE CASE
    WHEN sr.resolution_type = 'override' THEN override_snap.snapshot_on_hand
    ELSE latest_snap.snapshot_on_hand
  END IS NULL
  LIMIT 1;

  IF v_missing_snap_variant IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot post stocktake %: variant % has count lines with no system snapshot',
      p_stocktake_id, v_missing_snap_variant USING ERRCODE = 'ST012';
  END IF;

  WITH variant_scans AS (
    SELECT
      stl.variant_id,
      COUNT(*) AS scan_count,
      SUM(stl.counted_quantity) AS sum_counted
    FROM public.stocktake_lines stl
    WHERE stl.stocktake_id = p_stocktake_id
    GROUP BY stl.variant_id
  ),
  reconciled AS (
    SELECT
      vs.variant_id,
      CASE
        WHEN sr.resolution_type = 'override' THEN sr.resolved_quantity
        WHEN sr.resolution_type = 'sum' THEN sr.resolved_quantity
        ELSE vs.sum_counted
      END AS effective_counted,
      CASE
        WHEN sr.resolution_type = 'override' THEN override_snap.snapshot_on_hand
        ELSE latest_snap.snapshot_on_hand
      END AS effective_snapshot
    FROM variant_scans vs
    LEFT JOIN public.stocktake_resolutions sr 
      ON sr.stocktake_id = p_stocktake_id AND sr.variant_id = vs.variant_id
    LEFT JOIN LATERAL (
      SELECT stls.snapshot_on_hand
      FROM public.stocktake_line_snapshots stls
      WHERE stls.line_id = sr.chosen_line_id
    ) override_snap ON sr.resolution_type = 'override'
    LEFT JOIN LATERAL (
      SELECT stls.snapshot_on_hand
      FROM public.stocktake_lines stl
      JOIN public.stocktake_line_snapshots stls ON stls.line_id = stl.id
      WHERE stl.stocktake_id = p_stocktake_id AND stl.variant_id = vs.variant_id
      ORDER BY stl.created_at DESC
      LIMIT 1
    ) latest_snap ON (sr.resolution_type IS NULL OR sr.resolution_type <> 'override')
  ),
  variant_deltas AS (
    SELECT
      variant_id,
      (effective_counted - effective_snapshot) AS delta
    FROM reconciled
  )
  -- An opening_balance movement may be negative, because an opening count establishes
  -- the true quantity over a migrated placeholder, and the sum of a variant's opening_balance
  -- movements is its established opening quantity.
  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id,
    note,
    posting_date,
    transaction_id
  )
  SELECT
    vd.variant_id,
    vd.delta,
    CASE 
      WHEN v_st.is_opening_count THEN 'opening_balance'::stock_movement_reason
      ELSE 'stocktake_correction'::stock_movement_reason
    END,
    'stocktake',
    v_st.id::text,
    p_actor_id,
    CASE
      WHEN v_st.is_opening_count THEN 'Opening count: ' || v_st.stocktake_number
      ELSE 'Stocktake correction: ' || v_st.stocktake_number
    END,
    v_effective_posting,
    v_tx_id
  FROM variant_deltas vd
  WHERE vd.delta <> 0; -- Ledger forbids zero delta

  -- 7. Scoped cost recomputation for affected variants
  FOR v_var IN (
    SELECT DISTINCT variant_id 
    FROM public.stocktake_lines 
    WHERE stocktake_id = p_stocktake_id
  ) LOOP
    PERFORM public.recompute_variant_cost(v_var.variant_id, v_effective_posting);
  END LOOP;

  -- 8. Mark stocktake posted and record effective posting date
  UPDATE public.stocktakes
  SET status = 'posted',
      posting_date = v_effective_posting,
      transaction_id = v_tx_id,
      posted_by = p_actor_id,
      posted_at = now(),
      updated_at = now()
  WHERE id = p_stocktake_id;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."post_stocktake"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.rebuild_on_hand (
  p_variant_id uuid
)
  RETURNS TABLE (
    variant_id       uuid,
    previous_on_hand numeric,
    repaired_on_hand numeric,
    delta            numeric
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_cached_on_hand numeric(12,3);
  v_true_on_hand   numeric(12,3);
BEGIN
  SELECT pv.on_hand INTO v_cached_on_hand
  FROM public.product_variants pv
  WHERE pv.id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', p_variant_id USING ERRCODE = 'ST002';
  END IF;

  SELECT COALESCE(SUM(sm.quantity_delta), 0) INTO v_true_on_hand
  FROM public.stock_movements sm
  WHERE sm.variant_id = p_variant_id;

  IF v_cached_on_hand IS DISTINCT FROM v_true_on_hand THEN
    PERFORM set_config('inventory.allow_on_hand_repair', 'true', true);

    UPDATE public.product_variants
    SET on_hand = v_true_on_hand,
        updated_at = now()
    WHERE id = p_variant_id;
  END IF;

  PERFORM public.recompute_variant_cost(p_variant_id);

  RETURN QUERY SELECT p_variant_id, v_cached_on_hand, v_true_on_hand, (v_true_on_hand - v_cached_on_hand);
END;
$function$;

REVOKE ALL ON FUNCTION "public"."rebuild_on_hand"(uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.recompute_variant_cost (
  p_variant_id uuid,
  p_from_date  timestamp with time zone DEFAULT NULL::timestamp WITH time zone
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_m record;
  v_qty numeric(12,3) := 0;
  v_basis_qty numeric(12,3) := 0;
  v_avg_cost numeric(10,4) := 0;
  v_has_unknown boolean := false;
  v_unit_cost numeric(10,2);
  v_total_cost numeric(12,2);
  v_opening_cost numeric(10,2);
  v_anchor_found boolean := false;
  v_lock_k1 integer;
  v_lock_k2 integer;
BEGIN
  v_lock_k1 := ('x' || substr(replace(p_variant_id::text, '-', ''), 1, 8))::bit(32)::integer;
  v_lock_k2 := ('x' || substr(replace(p_variant_id::text, '-', ''), 9, 8))::bit(32)::integer;
  PERFORM pg_advisory_xact_lock(v_lock_k1, v_lock_k2);

  SELECT opening_cost INTO v_opening_cost
  FROM public.variant_costs
  WHERE variant_id = p_variant_id;

  IF p_from_date IS NOT NULL THEN
    SELECT 
      running_quantity, 
      running_cost_basis_qty, 
      running_avg_cost, 
      has_unknown_cost_basis
    INTO 
      v_qty, 
      v_basis_qty, 
      v_avg_cost, 
      v_has_unknown
    FROM public.stock_movement_costs
    WHERE variant_id = p_variant_id AND posting_date < p_from_date
    ORDER BY posting_date DESC, created_at DESC, movement_id DESC
    LIMIT 1;

    IF FOUND THEN
      v_anchor_found := true;
    END IF;
  END IF;

  IF p_from_date IS NOT NULL THEN
    DELETE FROM public.stock_movement_costs
    WHERE variant_id = p_variant_id AND posting_date >= p_from_date;

    IF NOT v_anchor_found THEN
      v_qty := 0;
      v_basis_qty := 0;
      v_avg_cost := 0;
      v_has_unknown := false;
    END IF;
  ELSE
    DELETE FROM public.stock_movement_costs WHERE variant_id = p_variant_id;
    v_qty := 0;
    v_basis_qty := 0;
    v_avg_cost := 0;
    v_has_unknown := false;
  END IF;

  FOR v_m IN (
    SELECT
      sm.id AS movement_id,
      sm.posting_date,
      sm.created_at,
      sm.quantity_delta,
      sm.reason,
      sm.reference_type,
      sm.reference_id,
      grlc.unit_cost AS receipt_cost
    FROM public.stock_movements sm
    LEFT JOIN public.goods_receipt_lines grl 
      ON sm.reason = 'goods_receipt' 
     AND sm.reference_type = 'goods_receipt_line' 
     AND grl.id::text = sm.reference_id
    LEFT JOIN public.goods_receipt_line_costs grlc 
      ON grlc.line_id = grl.id
    WHERE sm.variant_id = p_variant_id
      AND (p_from_date IS NULL OR sm.posting_date >= p_from_date)
    ORDER BY sm.posting_date ASC, sm.created_at ASC, sm.id ASC
  ) LOOP

    IF v_m.reason = 'goods_receipt' THEN
      v_unit_cost := COALESCE(v_m.receipt_cost, 0);
      v_total_cost := ROUND(v_m.quantity_delta * v_unit_cost, 2);

      IF v_basis_qty <= 0 THEN
        v_avg_cost := v_unit_cost;
        v_basis_qty := v_m.quantity_delta;
      ELSE
        v_avg_cost := ((v_basis_qty * v_avg_cost) + (v_m.quantity_delta * v_unit_cost)) / (v_basis_qty + v_m.quantity_delta);
        v_basis_qty := v_basis_qty + v_m.quantity_delta;
      END IF;
      v_qty := v_qty + v_m.quantity_delta;

    ELSIF v_m.reason = 'opening_balance' THEN
      IF v_opening_cost IS NOT NULL AND v_opening_cost > 0 THEN
        v_unit_cost := v_opening_cost;
        v_total_cost := ROUND(v_m.quantity_delta * v_unit_cost, 2);
        IF v_basis_qty <= 0 THEN
          v_avg_cost := v_unit_cost;
          v_basis_qty := v_m.quantity_delta;
        ELSE
          v_avg_cost := ((v_basis_qty * v_avg_cost) + (v_m.quantity_delta * v_unit_cost)) / (v_basis_qty + v_m.quantity_delta);
          v_basis_qty := v_basis_qty + v_m.quantity_delta;
        END IF;
        v_has_unknown := false;
      ELSE
        v_unit_cost := 0;
        v_total_cost := 0;
        v_has_unknown := true;
      END IF;
      v_qty := v_qty + v_m.quantity_delta;

    ELSIF v_m.reason = 'customer_return' THEN
      v_unit_cost := NULL;

      IF v_m.reference_type = 'order' AND v_m.reference_id IS NOT NULL THEN
        SELECT smc.unit_cost INTO v_unit_cost
        FROM public.stock_movements sm_orig
        JOIN public.stock_movement_costs smc ON smc.movement_id = sm_orig.id
        WHERE sm_orig.variant_id = p_variant_id
          AND sm_orig.reference_type = 'order'
          AND sm_orig.reference_id = v_m.reference_id
          AND sm_orig.reason IN ('online_sale', 'counter_sale')
          AND (sm_orig.posting_date, sm_orig.created_at, sm_orig.id) < (v_m.posting_date, v_m.created_at, v_m.movement_id)
        ORDER BY sm_orig.posting_date DESC, sm_orig.created_at DESC, sm_orig.id DESC
        LIMIT 1;
      END IF;

      v_unit_cost := COALESCE(v_unit_cost, v_avg_cost);
      v_total_cost := ROUND(v_m.quantity_delta * v_unit_cost, 2);

      IF v_basis_qty <= 0 THEN
        v_avg_cost := v_unit_cost;
        v_basis_qty := v_m.quantity_delta;
      ELSE
        v_avg_cost := ((v_basis_qty * v_avg_cost) + (v_m.quantity_delta * v_unit_cost)) / (v_basis_qty + v_m.quantity_delta);
        v_basis_qty := v_basis_qty + v_m.quantity_delta;
      END IF;
      v_qty := v_qty + v_m.quantity_delta;

    ELSE
      v_unit_cost := v_avg_cost;
      v_total_cost := ROUND(ABS(v_m.quantity_delta) * v_unit_cost, 2);
      v_qty := v_qty + v_m.quantity_delta;
      v_basis_qty := GREATEST(0, v_basis_qty + v_m.quantity_delta);
      IF v_basis_qty = 0 AND v_qty > 0 THEN
        v_has_unknown := true;
      END IF;
    END IF;

    INSERT INTO public.stock_movement_costs (
      movement_id,
      variant_id,
      posting_date,
      created_at,
      quantity_delta,
      unit_cost,
      total_cost,
      running_quantity,
      running_cost_basis_qty,
      running_avg_cost,
      has_unknown_cost_basis,
      computed_at
    ) VALUES (
      v_m.movement_id,
      p_variant_id,
      v_m.posting_date,
      v_m.created_at,
      v_m.quantity_delta,
      v_unit_cost,
      v_total_cost,
      v_qty,
      v_basis_qty,
      v_avg_cost,
      v_has_unknown,
      now()
    );
  END LOOP;

  INSERT INTO public.variant_costs (variant_id, cost_price, updated_at)
  VALUES (p_variant_id, ROUND(v_avg_cost, 2), now())
  ON CONFLICT (variant_id)
  DO UPDATE SET
    cost_price = EXCLUDED.cost_price,
    updated_at = EXCLUDED.updated_at;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."recompute_variant_cost"(uuid, timestamp WITH time zone) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.refuse_users_truncate()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  RAISE EXCEPTION 'public.users cannot be truncated: at least one admin must remain' USING ERRCODE = 'ST040';
END;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_goods_receipt (
  p_receipt_id uuid,
  p_actor_id   uuid,
  p_reason     text DEFAULT 'Clerical error correction'::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_receipt record;
  v_rev_tx_id uuid := gen_random_uuid();
  v_var record;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor ID is required to attribute movements' USING ERRCODE = 'ST007';
  END IF;

  SELECT * INTO v_receipt
  FROM public.goods_receipts
  WHERE id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found: %', p_receipt_id USING ERRCODE = 'P0002';
  END IF;

  IF v_receipt.status <> 'posted' THEN
    RAISE EXCEPTION 'Only posted receipts can be reversed; receipt is %', v_receipt.status
      USING ERRCODE = 'ST006';
  END IF;

  FOR v_var IN (
    SELECT
      sm.variant_id,
      pv.sku,
      SUM(sm.quantity_delta) AS received_qty,
      pv.on_hand
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = v_receipt.transaction_id
    GROUP BY sm.variant_id, pv.sku, pv.on_hand
  ) LOOP
    IF v_var.on_hand < v_var.received_qty THEN
      RAISE EXCEPTION 'Cannot reverse receipt %: variant % (SKU: %) has % units already consumed (% on hand, % received)',
        v_receipt.receipt_number,
        v_var.variant_id,
        COALESCE(v_var.sku, 'N/A'),
        (v_var.received_qty - v_var.on_hand),
        v_var.on_hand,
        v_var.received_qty
        USING ERRCODE = 'ST008';
    END IF;
  END LOOP;

  INSERT INTO public.stock_movements (
    variant_id,
    quantity_delta,
    reason,
    reference_type,
    reference_id,
    actor_id,
    note,
    posting_date,
    transaction_id,
    correlation_id
  )
  SELECT
    sm.variant_id,
    -sm.quantity_delta,
    'return_to_supplier'::stock_movement_reason,
    'goods_receipt_line',
    sm.reference_id,
    p_actor_id,
    'Reversal of receipt ' || v_receipt.receipt_number || ': ' || p_reason,
    v_receipt.posting_date,
    v_rev_tx_id,
    sm.transaction_id
  FROM public.stock_movements sm
  WHERE sm.transaction_id = v_receipt.transaction_id;

  FOR v_var IN (
    SELECT DISTINCT variant_id
    FROM public.stock_movements
    WHERE transaction_id = v_receipt.transaction_id
  ) LOOP
    PERFORM public.recompute_variant_cost(v_var.variant_id, v_receipt.posting_date);
  END LOOP;

  UPDATE public.goods_receipts
  SET status = 'reversed',
      updated_at = now()
  WHERE id = p_receipt_id;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."reverse_goods_receipt"(uuid, uuid, text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.search_products (
  query_text text,
  lang_code  text DEFAULT 'az'::text
)
  RETURNS TABLE (
    id          uuid,
    slug        text,
    price       numeric,
    title       text,
    description text,
    rank        real
  )
  LANGUAGE sql
  STABLE
  AS $function$
  select
    p.id,
    p.slug,
    p.price,
    pt.title,
    pt.description,
    ts_rank(p.search_vector, to_tsquery('simple', unaccent(query_text) || ':*')) as rank
  from public.products p
  join public.product_translations pt on pt.product_id = p.id and pt.lang_code = search_products.lang_code
  where p.search_vector @@ to_tsquery('simple', unaccent(query_text) || ':*')
  order by rank desc
  limit 50;
$function$;

CREATE OR REPLACE FUNCTION public.set_order_delivery_fee (
  p_actor uuid,
  p_order uuid,
  p_fee   numeric
)
  RETURNS TABLE (
    old_fee   numeric,
    new_fee   numeric,
    total_azn numeric,
    status    text
  )
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  v_old_fee numeric;
  v_old_total numeric;
  v_status public.order_status;
  v_new_total numeric;
BEGIN
  SELECT o.delivery_fee_azn, o.total_azn, o.status
  INTO v_old_fee, v_old_total, v_status
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'ST050';
  END IF;

  IF v_status IN ('delivered', 'cancelled', 'refused_at_delivery') THEN
    RAISE EXCEPTION 'Order status closed for fee modification' USING ERRCODE = 'ST051';
  END IF;

  IF v_old_fee IS NOT NULL AND v_old_fee = p_fee THEN
    old_fee := v_old_fee;
    new_fee := p_fee;
    total_azn := v_old_total;
    status := v_status::text;
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE public.orders AS o
  SET delivery_fee_azn = p_fee
  WHERE o.id = p_order
  RETURNING o.total_azn INTO v_new_total;

  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, changes)
  VALUES (
    p_actor,
    'set_delivery_fee',
    'order',
    p_order,
    jsonb_build_object(
      'old_fee', v_old_fee,
      'new_fee', p_fee,
      'old_total', v_old_total,
      'new_total', v_new_total
    )
  );

  old_fee := v_old_fee;
  new_fee := p_fee;
  total_azn := v_new_total;
  status := v_status::text;
  RETURN NEXT;
  RETURN;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."set_order_delivery_fee"(uuid, uuid, numeric) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.set_product_stock_safe (
  p_product_id   uuid,
  p_target_stock numeric,
  p_actor_id     uuid    DEFAULT NULL::uuid,
  p_reason       text    DEFAULT 'manual_adjustment'::text,
  p_note         text    DEFAULT NULL::text
)
  RETURNS numeric
  LANGUAGE plpgsql
  AS $function$
BEGIN
  RETURN set_variant_stock_safe(p_product_id, p_target_stock, p_actor_id, p_reason, p_note);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_user_role (
  p_actor uuid,
  p_user  uuid,
  p_role  text
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  v_old_role text;
BEGIN
  SELECT role INTO v_old_role
  FROM public.users
  WHERE id = p_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041';
  END IF;

  IF v_old_role = p_role THEN
    RETURN v_old_role;
  END IF;

  UPDATE public.users
  SET role = p_role
  WHERE id = p_user;

  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, changes)
  VALUES (
    p_actor,
    'change_user_role',
    'user',
    p_user,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_role)
  );

  RETURN v_old_role;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."set_user_role"(uuid, uuid, text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.set_variant_stock_safe (
  p_variant_id   uuid,
  p_target_stock numeric,
  p_actor_id     uuid    DEFAULT NULL::uuid,
  p_reason       text    DEFAULT 'manual_adjustment'::text,
  p_note         text    DEFAULT NULL::text
)
  RETURNS numeric
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_variant_id uuid;
  v_current_on_hand numeric;
  v_delta numeric;
  v_reason text;
  v_resulting_on_hand numeric;
BEGIN
  IF p_target_stock < 0 THEN
    RAISE EXCEPTION 'Target stock cannot be negative' USING ERRCODE = 'ST001';
  END IF;

  SELECT id, on_hand INTO v_variant_id, v_current_on_hand
  FROM public.product_variants
  WHERE id = p_variant_id
  FOR UPDATE;

  IF v_variant_id IS NULL THEN
    SELECT id, on_hand INTO v_variant_id, v_current_on_hand
    FROM public.product_variants
    WHERE product_id = p_variant_id AND is_default = true
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'Variant not found for identifier %', p_variant_id USING ERRCODE = 'ST002';
  END IF;

  v_delta := p_target_stock - v_current_on_hand;

  IF v_delta <> 0 THEN
    v_reason := COALESCE(p_reason, CASE WHEN v_delta > 0 THEN 'manual_adjustment' ELSE 'damage_write_off' END);
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, actor_id, note
    ) VALUES (
      v_variant_id, v_delta, v_reason::stock_movement_reason, 'manual', p_actor_id, COALESCE(p_note, 'Stock adjustment to ' || p_target_stock)
    );
  END IF;

  SELECT on_hand INTO v_resulting_on_hand
  FROM public.product_variants
  WHERE id = v_variant_id;

  RETURN v_resulting_on_hand;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_apply_stock_movement()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_new_stock numeric(12,3);
  v_allow_negative boolean := false;
  v_reserved numeric(12,3) := 0;
  v_track_stock boolean;
BEGIN
  SELECT track_stock INTO v_track_stock
  FROM public.product_variants
  WHERE id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Stock movements cannot be created for non-tracked variant %', NEW.variant_id
      USING ERRCODE = 'ST030';
  END IF;
  SELECT COALESCE(allow_negative_stock, false) INTO v_allow_negative
  FROM public.site_settings
  LIMIT 1;
  IF NEW.reason = 'online_sale' AND NOT v_allow_negative THEN
    SELECT COALESCE(SUM(quantity), 0) INTO v_reserved
    FROM public.reservations
    WHERE variant_id = NEW.variant_id
      AND status = 'active'
      AND (expires_at IS NULL OR expires_at > now());
    IF (SELECT on_hand FROM public.product_variants WHERE id = NEW.variant_id) + NEW.quantity_delta < v_reserved THEN
      RAISE EXCEPTION 'Insufficient available stock for variant % (available: %, requested: %)',
        NEW.variant_id,
        GREATEST(0, (SELECT on_hand FROM public.product_variants WHERE id = NEW.variant_id) - v_reserved),
        -NEW.quantity_delta
        USING ERRCODE = 'ST014';
    END IF;
  END IF;
  IF v_allow_negative THEN
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
    END IF;
    IF v_new_stock < 0 THEN
      NEW.negative_stock_override := true;
    END IF;
  ELSE
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id AND (on_hand + NEW.quantity_delta) >= 0
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = NEW.variant_id) THEN
        RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
      ELSE
        RAISE EXCEPTION 'Insufficient stock for variant %', NEW.variant_id USING ERRCODE = 'ST001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_capture_stocktake_line_snapshot()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_current_on_hand numeric(12,3);
BEGIN
  -- Authoritative system on-hand read at the microsecond of line creation
  SELECT COALESCE(on_hand, 0) INTO v_current_on_hand
  FROM public.product_variants
  WHERE id = NEW.variant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;

  INSERT INTO public.stocktake_line_snapshots (
    line_id,
    snapshot_on_hand,
    captured_at
  ) VALUES (
    NEW.id,
    v_current_on_hand,
    now()
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_counter_sale_payments_immutable()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  RAISE EXCEPTION 'counter_sale_payments is immutable: updates and deletes are forbidden' USING ERRCODE = '2BP01';
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_guard_staff_price_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  IF NEW.price IS DISTINCT FROM OLD.price THEN
    IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'staff') THEN
      RAISE EXCEPTION 'Staff are not permitted to change product prices' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_guard_stocktake_lines_track_stock()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
DECLARE
  v_track_stock boolean;
BEGIN
  SELECT track_stock INTO v_track_stock
  FROM public.product_variants
  WHERE id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Cannot add non-tracked variant % to stocktake line', NEW.variant_id
      USING ERRCODE = 'ST034';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_guard_track_stock_change()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  IF OLD.track_stock = true AND NEW.track_stock = false THEN
    IF OLD.on_hand <> 0 THEN
      RAISE EXCEPTION 'Cannot disable stock tracking for variant % with non-zero on_hand (%)',
        OLD.id, OLD.on_hand USING ERRCODE = 'ST031';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.stocktake_lines sl
      JOIN public.stocktakes st ON st.id = sl.stocktake_id
      WHERE sl.variant_id = OLD.id AND st.status IN ('draft', 'in_progress')
    ) THEN
      RAISE EXCEPTION 'Cannot disable stock tracking for variant % on active stocktake',
        OLD.id USING ERRCODE = 'ST032';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.variant_id = OLD.id AND r.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Cannot disable stock tracking for variant % with active reservations',
        OLD.id USING ERRCODE = 'ST033';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_guard_variant_on_hand_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  IF NEW.on_hand IS DISTINCT FROM OLD.on_hand AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Direct update of product_variants.on_hand is forbidden. Changes must be recorded via stock_movements.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_guard_variant_uom_immutable()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  IF NEW.unit_of_measure IS DISTINCT FROM OLD.unit_of_measure THEN
    IF EXISTS (SELECT 1 FROM public.stock_movements WHERE variant_id = OLD.id) THEN
      RAISE EXCEPTION 'unit_of_measure cannot be changed once stock movements exist for variant %', OLD.id
        USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_stock_movements_immutable()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only: updates and deletes are forbidden' USING ERRCODE = '2BP01';
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_product_search_vector()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
begin
  update public.products p
  set search_vector = (
    select to_tsvector('simple',
      coalesce(string_agg(pt.title, ' '), '') || ' ' ||
      coalesce(string_agg(pt.description, ' '), '')
    )
    from public.product_translations pt
    where pt.product_id = p.id
  )
  where p.id = new.product_id;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.verify_stock_integrity()
  RETURNS TABLE (
    variant_id     uuid,
    sku            text,
    check_name     text,
    expected_value numeric,
    actual_value   numeric,
    diff           numeric,
    details        text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
BEGIN
  RETURN QUERY
  (
    WITH ledger_totals AS (
      SELECT sm.variant_id, COALESCE(SUM(sm.quantity_delta), 0) AS true_qty
      FROM public.stock_movements sm
      GROUP BY sm.variant_id
    )
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'ledger_vs_on_hand'::text AS check_name,
      COALESCE(lt.true_qty, 0) AS expected_value,
      pv.on_hand AS actual_value,
      (pv.on_hand - COALESCE(lt.true_qty, 0)) AS diff,
      'Cached on_hand does not match sum of stock_movements'::text AS details
    FROM public.product_variants pv
    LEFT JOIN ledger_totals lt ON lt.variant_id = pv.id
    WHERE pv.on_hand IS DISTINCT FROM COALESCE(lt.true_qty, 0)
  )

  UNION ALL

  (
    WITH latest_projection AS (
      SELECT DISTINCT ON (smc.variant_id)
        smc.variant_id,
        smc.running_quantity,
        smc.running_avg_cost
      FROM public.stock_movement_costs smc
      ORDER BY smc.variant_id, smc.posting_date DESC, smc.created_at DESC, smc.movement_id DESC
    ),
    ledger_totals AS (
      SELECT sm.variant_id, COALESCE(SUM(sm.quantity_delta), 0) AS true_qty
      FROM public.stock_movements sm
      GROUP BY sm.variant_id
    )
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'projection_vs_ledger'::text AS check_name,
      lt.true_qty AS expected_value,
      lp.running_quantity AS actual_value,
      (lp.running_quantity - lt.true_qty) AS diff,
      'Projection running_quantity diverges from cumulative ledger sum'::text AS details
    FROM latest_projection lp
    JOIN ledger_totals lt ON lt.variant_id = lp.variant_id
    JOIN public.product_variants pv ON pv.id = lp.variant_id
    WHERE lp.running_quantity IS DISTINCT FROM lt.true_qty
  )

  UNION ALL

  (
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'unvalued_movement'::text AS check_name,
      1::numeric AS expected_value,
      0::numeric AS actual_value,
      -1::numeric AS diff,
      ('Movement ' || sm.id::text || ' has no row in stock_movement_costs')::text AS details
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    LEFT JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE smc.movement_id IS NULL
  )

  UNION ALL

  (
    WITH latest_projection AS (
      SELECT DISTINCT ON (smc.variant_id)
        smc.variant_id,
        smc.running_avg_cost
      FROM public.stock_movement_costs smc
      ORDER BY smc.variant_id, smc.posting_date DESC, smc.created_at DESC, smc.movement_id DESC
    )
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'cache_vs_projection'::text AS check_name,
      ROUND(lp.running_avg_cost, 2) AS expected_value,
      vc.cost_price AS actual_value,
      (vc.cost_price - ROUND(lp.running_avg_cost, 2)) AS diff,
      'variant_costs.cost_price cache is stale relative to latest projection running average'::text AS details
    FROM public.variant_costs vc
    JOIN latest_projection lp ON lp.variant_id = vc.variant_id
    JOIN public.product_variants pv ON pv.id = vc.variant_id
    WHERE vc.cost_price IS DISTINCT FROM ROUND(lp.running_avg_cost, 2)
  );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."verify_stock_integrity"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.void_counter_sale (
  p_id           uuid,
  p_reason       text,
  p_session_user uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  AS $function$
DECLARE
  v_status text;
  v_posting timestamptz;
  v_var record;
BEGIN
  IF p_reason IS NULL OR char_length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A void needs a reason' USING ERRCODE = 'ST026';
  END IF;
  SELECT status, posting_date INTO v_status, v_posting
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status = 'voided' THEN
    RAISE EXCEPTION 'Counter sale % is already voided', p_id USING ERRCODE = 'ST022';
  END IF;
  IF v_status = 'posted' THEN
    PERFORM 1 FROM public.product_variants pv
    WHERE pv.id IN (SELECT variant_id FROM public.counter_sale_lines WHERE sale_id = p_id)
    ORDER BY pv.id
    FOR UPDATE;
    INSERT INTO public.stock_movements (
      variant_id, quantity_delta, reason, reference_type, reference_id, transaction_id,
      correlation_id, posting_date, actor_id, note
    )
    SELECT sm.variant_id, -sm.quantity_delta, 'counter_sale', 'counter_sale', sm.reference_id,
           sm.transaction_id, sm.id, sm.posting_date, p_session_user, 'void'
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    WHERE sm.transaction_id = p_id AND sm.reference_type = 'counter_sale' AND sm.quantity_delta < 0
      AND pv.track_stock = true
    ORDER BY sm.created_at, sm.id;
    FOR v_var IN
      SELECT DISTINCT csl.variant_id
      FROM public.counter_sale_lines csl
      JOIN public.product_variants pv ON pv.id = csl.variant_id
      WHERE csl.sale_id = p_id AND pv.track_stock = true
      ORDER BY 1
    LOOP
      PERFORM public.recompute_variant_cost(v_var.variant_id, v_posting);
    END LOOP;
    UPDATE public.counter_sale_lines l
    SET posted_after_count = EXISTS (
      SELECT 1 FROM public.stocktake_line_snapshots s
      JOIN public.stocktake_lines sl ON sl.id = s.line_id
      JOIN public.stocktakes st ON st.id = sl.stocktake_id AND st.status <> 'cancelled'
      WHERE sl.variant_id = l.variant_id AND s.captured_at > v_posting)
    WHERE l.sale_id = p_id;
  END IF;
  UPDATE public.counter_sales
  SET status = 'voided', voided_by = p_session_user, voided_at = now(), void_reason = trim(p_reason)
  WHERE id = p_id;
  RETURN public.counter_sale_json(p_id);
END;
$function$;

REVOKE ALL ON FUNCTION "public"."void_counter_sale"(uuid, text, uuid) FROM PUBLIC, "anon", "authenticated";

ALTER TABLE "public"."bundle_lines"
  ADD CONSTRAINT "bundle_lines_bundle_id_fkey" FOREIGN KEY (bundle_id) REFERENCES public.bundles(id) ON DELETE CASCADE;

ALTER TABLE "public"."categories"
  ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES public.categories(id) ON DELETE SET NULL;

ALTER TABLE "public"."category_translations"
  ADD CONSTRAINT "category_translations_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE;

ALTER TABLE "public"."counter_sale_lines"
  ADD CONSTRAINT "counter_sale_lines_bundle_id_fkey" FOREIGN KEY (bundle_id) REFERENCES public.bundles(id) ON DELETE RESTRICT;

ALTER TABLE "public"."counter_sale_lines"
  ADD CONSTRAINT "counter_sale_lines_sale_id_fkey" FOREIGN KEY (sale_id) REFERENCES public.counter_sales(id) ON DELETE RESTRICT;

ALTER TABLE "public"."counter_sale_payments"
  ADD CONSTRAINT "counter_sale_payments_sale_id_fkey" FOREIGN KEY (sale_id) REFERENCES public.counter_sales(id) ON DELETE RESTRICT;

ALTER TABLE "public"."coupon_usages"
  ADD CONSTRAINT "coupon_usages_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES public.coupons(id) ON DELETE CASCADE;

ALTER TABLE "public"."goods_receipt_line_costs"
  ADD CONSTRAINT "goods_receipt_line_costs_line_id_fkey" FOREIGN KEY (line_id) REFERENCES public.goods_receipt_lines(id) ON DELETE CASCADE;

ALTER TABLE "public"."goods_receipt_costs"
  ADD CONSTRAINT "goods_receipt_costs_receipt_id_fkey" FOREIGN KEY (receipt_id) REFERENCES public.goods_receipts(id) ON DELETE CASCADE;

ALTER TABLE "public"."goods_receipt_lines"
  ADD CONSTRAINT "goods_receipt_lines_receipt_id_fkey" FOREIGN KEY (receipt_id) REFERENCES public.goods_receipts(id) ON DELETE CASCADE;

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "chk_orders_fee_before_dispatch"
    CHECK (((status <> ALL (ARRAY['courier_assigned'::public.order_status, 'shipped'::public.order_status, 'delivered'::public.order_status])) OR (delivery_fee_azn IS NOT NULL)))
    NOT VALID;

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES public.coupons(id);

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_delivery_fee_azn_check" CHECK ((delivery_fee_azn >= (0)::numeric));

ALTER TABLE "public"."order_items"
  ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;

ALTER TABLE "public"."order_status_history"
  ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;

ALTER TABLE "public"."page_translations"
  ADD CONSTRAINT "page_translations_page_id_fkey" FOREIGN KEY (page_id) REFERENCES public.pages(id) ON DELETE CASCADE;

ALTER TABLE "public"."counter_sale_payments"
  ADD CONSTRAINT "counter_sale_payments_method_fkey" FOREIGN KEY (method) REFERENCES public.payment_methods(code);

ALTER TABLE "public"."product_categories"
  ADD CONSTRAINT "product_categories_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE;

ALTER TABLE "public"."product_option_values"
  ADD CONSTRAINT "product_option_values_option_type_id_fkey" FOREIGN KEY (option_type_id) REFERENCES public.product_option_types(id) ON DELETE CASCADE;

ALTER TABLE "public"."bundle_lines"
  ADD CONSTRAINT "bundle_lines_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE RESTRICT;

ALTER TABLE "public"."cart_items"
  ADD CONSTRAINT "cart_items_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."counter_sale_lines"
  ADD CONSTRAINT "counter_sale_lines_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE RESTRICT;

ALTER TABLE "public"."goods_receipt_lines"
  ADD CONSTRAINT "goods_receipt_lines_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE RESTRICT;

ALTER TABLE "public"."order_items"
  ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE SET NULL;

ALTER TABLE "public"."cart_items"
  ADD CONSTRAINT "cart_items_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."comments"
  ADD CONSTRAINT "comments_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."order_items"
  ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;

ALTER TABLE "public"."product_categories"
  ADD CONSTRAINT "product_categories_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."product_images"
  ADD CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."product_option_types"
  ADD CONSTRAINT "product_option_types_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."product_translations"
  ADD CONSTRAINT "product_translations_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."product_variants"
  ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."reservations"
  ADD CONSTRAINT "reservations_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE RESTRICT;

ALTER TABLE "public"."size_guides"
  ADD CONSTRAINT "size_guides_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE;

ALTER TABLE "public"."stock_movement_costs"
  ADD CONSTRAINT "stock_movement_costs_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."stock_movement_costs"
  ADD CONSTRAINT "stock_movement_costs_movement_id_fkey" FOREIGN KEY (movement_id) REFERENCES public.stock_movements(id) ON DELETE CASCADE;

ALTER TABLE "public"."stock_movements"
  ADD CONSTRAINT "stock_movements_reference_type_check"
    CHECK
    ((reference_type = ANY (ARRAY['order'::text, 'goods_receipt_line'::text, 'purchase_order'::text, 'stocktake'::text, 'manual'::text, 'reservation'::text,
    'counter_sale'::text])));

ALTER TABLE "public"."stock_movements"
  ADD CONSTRAINT "stock_movements_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE RESTRICT;

ALTER TABLE "public"."stocktake_line_snapshots"
  ADD CONSTRAINT "stocktake_line_snapshots_line_id_fkey" FOREIGN KEY (line_id) REFERENCES public.stocktake_lines(id) ON DELETE CASCADE;

ALTER TABLE "public"."stocktake_lines"
  ADD CONSTRAINT "stocktake_lines_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE RESTRICT;

ALTER TABLE "public"."stocktake_opening_costs"
  ADD CONSTRAINT "stocktake_opening_costs_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."stocktake_resolutions"
  ADD CONSTRAINT "stocktake_resolutions_chosen_line_id_fkey" FOREIGN KEY (chosen_line_id) REFERENCES public.stocktake_lines(id) ON DELETE SET NULL;

ALTER TABLE "public"."stocktake_resolutions"
  ADD CONSTRAINT "stocktake_resolutions_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."stocktake_lines"
  ADD CONSTRAINT "stocktake_lines_stocktake_id_fkey" FOREIGN KEY (stocktake_id) REFERENCES public.stocktakes(id) ON DELETE CASCADE;

ALTER TABLE "public"."stocktake_opening_costs"
  ADD CONSTRAINT "stocktake_opening_costs_stocktake_id_fkey" FOREIGN KEY (stocktake_id) REFERENCES public.stocktakes(id) ON DELETE CASCADE;

ALTER TABLE "public"."stocktake_resolutions"
  ADD CONSTRAINT "stocktake_resolutions_stocktake_id_fkey" FOREIGN KEY (stocktake_id) REFERENCES public.stocktakes(id) ON DELETE CASCADE;

ALTER TABLE "public"."goods_receipts"
  ADD CONSTRAINT "goods_receipts_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id) ON DELETE SET NULL;

ALTER TABLE "public"."users"
  ADD CONSTRAINT "users_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."admin_inbox_seen"
  ADD CONSTRAINT "admin_inbox_seen_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."audit_log"
  ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."bundles"
  ADD CONSTRAINT "bundles_created_by_fkey" FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE "public"."cart_items"
  ADD CONSTRAINT "cart_items_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."comments"
  ADD CONSTRAINT "comments_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."counter_sales"
  ADD CONSTRAINT "counter_sales_cashier_id_fkey" FOREIGN KEY (cashier_id) REFERENCES public.users(id);

ALTER TABLE "public"."counter_sales"
  ADD CONSTRAINT "counter_sales_posted_by_fkey" FOREIGN KEY (posted_by) REFERENCES public.users(id);

ALTER TABLE "public"."counter_sales"
  ADD CONSTRAINT "counter_sales_resolved_by_fkey" FOREIGN KEY (resolved_by) REFERENCES public.users(id);

ALTER TABLE "public"."counter_sales"
  ADD CONSTRAINT "counter_sales_voided_by_fkey" FOREIGN KEY (voided_by) REFERENCES public.users(id);

ALTER TABLE "public"."coupon_usages"
  ADD CONSTRAINT "coupon_usages_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."goods_receipts"
  ADD CONSTRAINT "goods_receipts_created_by_fkey" FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE "public"."goods_receipts"
  ADD CONSTRAINT "goods_receipts_posted_by_fkey" FOREIGN KEY (posted_by) REFERENCES public.users(id);

ALTER TABLE "public"."notifications"
  ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."orders"
  ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE "public"."reservations"
  ADD CONSTRAINT "reservations_created_by_fkey" FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE "public"."reservations"
  ADD CONSTRAINT "reservations_fulfilled_by_fkey" FOREIGN KEY (fulfilled_by) REFERENCES public.users(id);

ALTER TABLE "public"."reservations"
  ADD CONSTRAINT "reservations_released_by_fkey" FOREIGN KEY (released_by) REFERENCES public.users(id);

ALTER TABLE "public"."stock_movements"
  ADD CONSTRAINT "stock_movements_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES public.users(id);

ALTER TABLE "public"."stocktake_lines"
  ADD CONSTRAINT "stocktake_lines_counter_id_fkey" FOREIGN KEY (counter_id) REFERENCES public.users(id);

ALTER TABLE "public"."stocktake_resolutions"
  ADD CONSTRAINT "stocktake_resolutions_resolved_by_fkey" FOREIGN KEY (resolved_by) REFERENCES public.users(id);

ALTER TABLE "public"."stocktakes"
  ADD CONSTRAINT "stocktakes_created_by_fkey" FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE "public"."stocktakes"
  ADD CONSTRAINT "stocktakes_posted_by_fkey" FOREIGN KEY (posted_by) REFERENCES public.users(id);

ALTER TABLE "public"."variant_barcodes"
  ADD CONSTRAINT "variant_barcodes_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."variant_costs"
  ADD CONSTRAINT "variant_costs_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."variant_option_values"
  ADD CONSTRAINT "variant_option_values_option_value_id_fkey" FOREIGN KEY (option_value_id) REFERENCES public.product_option_values(id) ON DELETE CASCADE;

ALTER TABLE "public"."variant_option_values"
  ADD CONSTRAINT "variant_option_values_variant_id_fkey" FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;

ALTER TABLE "public"."wishlists"
  ADD CONSTRAINT "wishlists_product_id_fkey" FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE "public"."wishlists"
  ADD CONSTRAINT "wishlists_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE VIEW "public"."product_variant_availability" AS  SELECT pv.id AS variant_id,
    pv.product_id,
    pv.sku,
    pv.price,
    pv.on_hand,
    (COALESCE(r.active_reserved, (0)::numeric))::numeric(12,3) AS reserved_quantity,
    (
        CASE
            WHEN (pv.track_stock = false) THEN NULL::numeric
            ELSE GREATEST((0)::numeric, (pv.on_hand - COALESCE(r.active_reserved, (0)::numeric)))
        END)::numeric(12,3) AS available_quantity,
        CASE
            WHEN (pv.track_stock = false) THEN (0)::numeric(12,3)
            ELSE (GREATEST((0)::numeric, (COALESCE(r.active_reserved, (0)::numeric) - pv.on_hand)))::numeric(12,3)
        END AS deficit_quantity,
    pv.track_stock
   FROM (public.product_variants pv
     LEFT JOIN ( SELECT reservations.variant_id,
            sum(reservations.quantity) AS active_reserved
           FROM public.reservations
          WHERE ((reservations.status = 'active'::text) AND ((reservations.expires_at IS NULL) OR (reservations.expires_at > now())))
          GROUP BY reservations.variant_id) r ON ((r.variant_id = pv.id)));

REVOKE ALL ON TABLE "public"."product_variant_availability" FROM "anon", "authenticated";

CREATE VIEW "public"."product_variant_public_availability" AS  SELECT variant_id,
    product_id,
    available_quantity
   FROM public.product_variant_availability;

CREATE VIEW "public"."reservations_view" WITH (security_invoker=true) AS  SELECT id,
    reservation_number,
    variant_id,
    quantity,
    customer_name,
    customer_phone,
    hold_type,
    status,
        CASE
            WHEN ((status = 'active'::text) AND (expires_at IS NOT NULL) AND (expires_at < now())) THEN 'expired'::text
            ELSE status
        END AS effective_status,
    agreed_price,
    paid_amount,
    notes,
    expires_at,
    created_by,
    fulfilled_by,
    fulfilled_at,
    released_by,
    released_at,
    release_reason,
    created_at,
    updated_at
   FROM public.reservations r;

REVOKE ALL ON TABLE "public"."reservations_view" FROM "anon";

CREATE INDEX audit_log_actor_idx ON public.audit_log USING btree (actor_id);

CREATE INDEX audit_log_created_idx ON public.audit_log USING btree (created_at DESC);

CREATE INDEX audit_log_entity_idx ON public.audit_log USING btree (entity, entity_id);

CREATE INDEX cart_items_session_idx ON public.cart_items USING btree (session_id)
  WHERE (session_id IS NOT NULL);

CREATE INDEX cart_items_user_idx ON public.cart_items USING btree (user_id)
  WHERE (user_id IS NOT NULL);

CREATE INDEX comments_product_idx ON public.comments USING btree (product_id, approved);

CREATE UNIQUE INDEX idx_brand_entries_name_lower ON public.brand_entries USING btree (lower(name));

CREATE INDEX idx_counter_sale_lines_variant ON public.counter_sale_lines USING btree (variant_id);

CREATE INDEX idx_counter_sales_needs_owner ON public.counter_sales USING btree (created_at)
  WHERE (status = 'needs_owner'::text);

CREATE INDEX idx_counter_sales_posting_date ON public.counter_sales USING btree (posting_date DESC);

CREATE INDEX idx_goods_receipts_posting_date ON public.goods_receipts USING btree (posting_date DESC);

CREATE INDEX idx_goods_receipts_status ON public.goods_receipts USING btree (status);

CREATE INDEX idx_order_status_history_changed_at ON public.order_status_history USING btree (order_id, changed_at);

CREATE INDEX idx_order_status_history_order_id ON public.order_status_history USING btree (order_id);

CREATE UNIQUE INDEX idx_product_images_url ON public.product_images USING btree (product_id, url);

CREATE INDEX idx_product_variants_product_id_sort ON public.product_variants USING btree (product_id, sort_order);

CREATE UNIQUE INDEX idx_product_variants_single_default ON public.product_variants USING btree (product_id)
  WHERE (is_default = true);

CREATE INDEX idx_products_search_text_trgm ON public.products USING gin (search_text public.gin_trgm_ops);

CREATE INDEX idx_receipt_lines_receipt ON public.goods_receipt_lines USING btree (receipt_id);

CREATE INDEX idx_receipt_lines_variant ON public.goods_receipt_lines USING btree (variant_id);

CREATE INDEX idx_reservations_active_variant ON public.reservations USING btree (variant_id, quantity)
  WHERE (status = 'active'::text);

CREATE INDEX idx_reservations_aged_list ON public.reservations USING btree (created_at)
  WHERE ((status = 'active'::text) AND (expires_at IS NULL));

CREATE INDEX idx_reservations_customer_phone ON public.reservations USING btree (customer_phone);

CREATE UNIQUE INDEX idx_single_posted_opening_stocktake ON public.stocktakes USING btree (is_opening_count)
  WHERE ((is_opening_count = true) AND (status = 'posted'::text));

CREATE INDEX idx_size_guides_category_id ON public.size_guides USING btree (category_id);

CREATE UNIQUE INDEX idx_size_guides_category_unique ON public.size_guides USING btree (category_id);

CREATE INDEX idx_smc_replay_order ON public.stock_movement_costs USING btree (variant_id, posting_date, created_at, movement_id);

CREATE INDEX idx_stock_movements_correlation_id ON public.stock_movements USING btree (correlation_id)
  WHERE (correlation_id IS NOT NULL);

CREATE INDEX idx_stock_movements_created ON public.stock_movements USING btree (created_at DESC);

CREATE INDEX idx_stock_movements_posting_date ON public.stock_movements USING btree (posting_date DESC);

CREATE INDEX idx_stock_movements_transaction_id ON public.stock_movements USING btree (transaction_id)
  WHERE (transaction_id IS NOT NULL);

CREATE INDEX idx_stock_movements_variant_created ON public.stock_movements USING btree (variant_id, created_at DESC);

CREATE INDEX idx_stock_movements_variant_posting_date ON public.stock_movements USING btree (variant_id, posting_date DESC);

CREATE INDEX idx_stocktake_lines_composite ON public.stocktake_lines USING btree (stocktake_id, variant_id);

CREATE INDEX idx_stocktake_lines_counter ON public.stocktake_lines USING btree (counter_id);

CREATE INDEX idx_stocktake_lines_stocktake ON public.stocktake_lines USING btree (stocktake_id);

CREATE INDEX idx_stocktake_lines_variant ON public.stocktake_lines USING btree (variant_id);

CREATE INDEX idx_stocktakes_created ON public.stocktakes USING btree (created_at DESC);

CREATE INDEX idx_stocktakes_status ON public.stocktakes USING btree (status);

CREATE INDEX idx_variant_barcodes_barcode ON public.variant_barcodes USING btree (barcode);

CREATE UNIQUE INDEX idx_variant_barcodes_single_primary ON public.variant_barcodes USING btree (variant_id)
  WHERE (is_primary = true);

CREATE INDEX notifications_status_idx ON public.notifications USING btree (status)
  WHERE (status = ANY (ARRAY['pending'::text, 'retrying'::text]));

CREATE INDEX orders_created_idx ON public.orders USING btree (created_at DESC);

CREATE INDEX orders_status_idx ON public.orders USING btree (status);

CREATE INDEX orders_user_idx ON public.orders USING btree (user_id);

CREATE INDEX otp_requests_expires_idx ON public.otp_requests USING btree (expires_at);

CREATE INDEX otp_requests_phone_idx ON public.otp_requests USING btree (phone);

CREATE INDEX products_is_deal_idx ON public.products USING btree (is_deal_of_day)
  WHERE (is_deal_of_day = true);

CREATE INDEX products_is_featured_idx ON public.products USING btree (is_featured)
  WHERE (is_featured = true);

CREATE INDEX products_is_on_sale_idx ON public.products USING btree (is_on_sale)
  WHERE (is_on_sale = true);

CREATE INDEX products_search_vector_idx ON public.products USING gin (search_vector);

CREATE INDEX products_sort_order_idx ON public.products USING btree (sort_order);

CREATE TRIGGER trg_new_user
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE TRIGGER trg_banners_updated_at
  BEFORE UPDATE ON public.banners
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_brand_entries_updated_at
  BEFORE UPDATE ON public.brand_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_cart_updated_at
  BEFORE UPDATE ON public.cart_items
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER counter_sale_payments_no_update_delete
  BEFORE DELETE OR UPDATE ON public.counter_sale_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_counter_sale_payments_immutable();

CREATE CONSTRAINT TRIGGER trg_counter_sale_payments_sum
  AFTER INSERT OR DELETE OR UPDATE ON public.counter_sale_payments DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.chk_counter_sale_payments_sum();

CREATE CONSTRAINT TRIGGER trg_counter_sales_has_payments
  AFTER INSERT OR UPDATE OF total_amount ON public.counter_sales DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.chk_counter_sales_has_payments();

CREATE TRIGGER trg_orders_compute_total
  BEFORE INSERT OR UPDATE OF subtotal_azn, discount_azn, delivery_fee_azn, total_azn ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.orders_compute_total();

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_page_translations_updated_at
  BEFORE UPDATE ON public.page_translations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_pages_updated_at
  BEFORE UPDATE ON public.pages
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_product_search_vector
  AFTER INSERT OR UPDATE ON public.product_translations
  FOR EACH ROW
  EXECUTE FUNCTION public.update_product_search_vector();

CREATE TRIGGER trg_product_translations_search_text
  AFTER INSERT OR UPDATE OF title ON public.product_translations
  FOR EACH ROW
  WHEN ((new.lang_code = 'az'::text))
  EXECUTE FUNCTION public.fn_update_search_text();

CREATE TRIGGER product_variants_guard_on_hand
  BEFORE UPDATE OF on_hand ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_variant_on_hand_update();

CREATE TRIGGER product_variants_guard_price
  BEFORE UPDATE OF price ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_staff_price_update();

CREATE TRIGGER product_variants_guard_uom
  BEFORE UPDATE OF unit_of_measure ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_variant_uom_immutable();

CREATE TRIGGER trg_guard_variant_track_stock
  BEFORE UPDATE OF track_stock ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_track_stock_change();

CREATE TRIGGER trg_products_search_text
  AFTER INSERT OR UPDATE OF slug, brand ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_update_search_text();

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_site_settings_updated_at
  BEFORE UPDATE ON public.site_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER stock_movements_before_insert
  BEFORE INSERT ON public.stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_apply_stock_movement();

CREATE TRIGGER stock_movements_no_update_delete
  BEFORE DELETE OR UPDATE ON public.stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_stock_movements_immutable();

CREATE TRIGGER trg_guard_stocktake_lines_track_stock
  BEFORE INSERT ON public.stocktake_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_stocktake_lines_track_stock();

CREATE TRIGGER trg_stocktake_lines_capture_snapshot
  AFTER INSERT ON public.stocktake_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_capture_stocktake_line_snapshot();

CREATE TRIGGER trg_users_keep_one_admin
  AFTER DELETE OR UPDATE OF ROLE ON public.users
  FOR EACH ROW
  WHEN ((old.role = 'admin'::text))
  EXECUTE FUNCTION public.ensure_an_admin_remains();

CREATE TRIGGER trg_users_refuse_truncate
  BEFORE TRUNCATE ON public.users
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.refuse_users_truncate();

CREATE TRIGGER trg_users_role_immutable
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_role_immutability();

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "AdminInboxSeen: service role" ON "public"."admin_inbox_seen"
  FOR ALL
  TO "service_role"
  USING (true)
  WITH CHECK (true);

CREATE POLICY "audit_admin_read" ON "public"."audit_log"
  FOR SELECT
  TO PUBLIC
  USING (public.is_admin());

CREATE POLICY "Banners: admin all" ON "public"."banners"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Banners: public read active" ON "public"."banners"
  FOR SELECT
  TO PUBLIC
  USING ((active = true));

CREATE POLICY "brand_entries_public_read" ON "public"."brand_entries"
  FOR SELECT
  TO PUBLIC
  USING ((is_active = true));

CREATE POLICY "BundleLines: admin read" ON "public"."bundle_lines"
  FOR SELECT
  TO "authenticated"
  USING (public.is_admin());

CREATE POLICY "Bundles: admin read" ON "public"."bundles"
  FOR SELECT
  TO "authenticated"
  USING (public.is_admin());

CREATE POLICY "CartItems: own user" ON "public"."cart_items"
  FOR ALL
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Categories: admin write" ON "public"."categories"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Categories: public read" ON "public"."categories"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "CatTrans: admin write" ON "public"."category_translations"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "CatTrans: public read" ON "public"."category_translations"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Comments: admin all" ON "public"."comments"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Comments: own insert" ON "public"."comments"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((auth.uid() = user_id) AND (approved = false)));

CREATE POLICY "comments_public_read" ON "public"."comments"
  FOR SELECT
  TO PUBLIC
  USING (((approved = true) OR (user_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text))))));

CREATE POLICY "CounterSaleLines: admin read" ON "public"."counter_sale_lines"
  FOR SELECT
  TO "authenticated"
  USING (public.is_admin());

CREATE POLICY "CounterSalePayments: admin read" ON "public"."counter_sale_payments"
  FOR SELECT
  TO "authenticated"
  USING (public.is_admin());

CREATE POLICY "CounterSales: admin read" ON "public"."counter_sales"
  FOR SELECT
  TO "authenticated"
  USING (public.is_admin());

CREATE POLICY "CouponUsages: admin" ON "public"."coupon_usages"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "CouponUsages: own" ON "public"."coupon_usages"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Coupons: admin all" ON "public"."coupons"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "ReceiptCosts: admin only" ON "public"."goods_receipt_costs"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "ReceiptLineCosts: admin only" ON "public"."goods_receipt_line_costs"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "ReceiptLines: admin all" ON "public"."goods_receipt_lines"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "ReceiptLines: staff draft delete" ON "public"."goods_receipt_lines"
  FOR DELETE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))));

CREATE POLICY "ReceiptLines: staff draft insert" ON "public"."goods_receipt_lines"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))));

CREATE POLICY "ReceiptLines: staff draft update" ON "public"."goods_receipt_lines"
  FOR UPDATE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))))
  WITH CHECK (((quantity > (0)::numeric) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))));

CREATE POLICY "ReceiptLines: staff/admin read" ON "public"."goods_receipt_lines"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "GoodsReceipts: admin all" ON "public"."goods_receipts"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "GoodsReceipts: staff draft delete" ON "public"."goods_receipts"
  FOR DELETE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)));

CREATE POLICY "GoodsReceipts: staff draft insert" ON "public"."goods_receipts"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)));

CREATE POLICY "GoodsReceipts: staff draft update" ON "public"."goods_receipts"
  FOR UPDATE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)))
  WITH CHECK (((status = 'draft'::text) AND (posted_by IS NULL) AND (posted_at IS NULL) AND (transaction_id IS NULL)));

CREATE POLICY "GoodsReceipts: staff/admin read" ON "public"."goods_receipts"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "OrderItems: admin all" ON "public"."order_items"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "OrderItems: own via order" ON "public"."order_items"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.orders o
  WHERE ((o.id = order_items.order_id) AND (o.user_id = auth.uid())))));

CREATE POLICY "Users can read history for their own orders" ON "public"."order_status_history"
  FOR SELECT
  TO PUBLIC
  USING ((order_id IN ( SELECT orders.id
   FROM public.orders
  WHERE (orders.user_id = auth.uid()))));

CREATE POLICY "Orders: admin all" ON "public"."orders"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Orders: own" ON "public"."orders"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "PageTranslations: public read" ON "public"."page_translations"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Pages: admin all" ON "public"."pages"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Pages: public read published" ON "public"."pages"
  FOR SELECT
  TO PUBLIC
  USING ((published = true));

CREATE POLICY "PaymentMethods: authenticated read" ON "public"."payment_methods"
  FOR SELECT
  TO "authenticated"
  USING (true);

CREATE POLICY "ProdCats: admin write" ON "public"."product_categories"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "ProdCats: public read" ON "public"."product_categories"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "ProdImages: admin write" ON "public"."product_images"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "ProdImages: public read" ON "public"."product_images"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "OptionTypes: admin/staff write" ON "public"."product_option_types"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "OptionTypes: public read" ON "public"."product_option_types"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "OptionValues: admin/staff write" ON "public"."product_option_values"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "OptionValues: public read" ON "public"."product_option_values"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "ProdTrans: admin write" ON "public"."product_translations"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "ProdTrans: public read" ON "public"."product_translations"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Variants: admin write" ON "public"."product_variants"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Variants: public read" ON "public"."product_variants"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Variants: staff insert" ON "public"."product_variants"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));

CREATE POLICY "Variants: staff update" ON "public"."product_variants"
  FOR UPDATE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));

CREATE POLICY "Products: admin write" ON "public"."products"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Products: public read" ON "public"."products"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Reservations: admin all" ON "public"."reservations"
  FOR ALL
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "Reservations: staff insert" ON "public"."reservations"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))) AND (status = 'active'::text) AND (created_by = auth.uid()) AND (fulfilled_by IS NULL) AND
    (released_by IS NULL)));

CREATE POLICY "Reservations: staff/admin read" ON "public"."reservations"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "SiteSettings: public read" ON "public"."site_settings"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "size_guides_read" ON "public"."size_guides"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "MovementCosts: admin only" ON "public"."stock_movement_costs"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Movements: staff/admin read" ON "public"."stock_movements"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "LineSnapshots: admin only" ON "public"."stocktake_line_snapshots"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "StocktakeLines: admin all" ON "public"."stocktake_lines"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "StocktakeLines: staff draft delete own" ON "public"."stocktake_lines"
  FOR DELETE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (counter_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))));

CREATE POLICY "StocktakeLines: staff draft insert" ON "public"."stocktake_lines"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (counter_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))));

CREATE POLICY "StocktakeLines: staff draft update own" ON "public"."stocktake_lines"
  FOR UPDATE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (counter_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))))
  WITH CHECK (((counter_id = auth.uid()) AND (counted_quantity >= (0)::numeric) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))));

CREATE POLICY "StocktakeLines: staff/admin read" ON "public"."stocktake_lines"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "StocktakeOpeningCosts: admin only" ON "public"."stocktake_opening_costs"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "StocktakeResolutions: admin only" ON "public"."stocktake_resolutions"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Stocktakes: admin all" ON "public"."stocktakes"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Stocktakes: staff draft insert" ON "public"."stocktakes"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text) AND (is_opening_count = false) AND (posted_by IS NULL) AND (posted_at IS NULL) AND
    (transaction_id IS NULL)));

CREATE POLICY "Stocktakes: staff draft update" ON "public"."stocktakes"
  FOR UPDATE
  TO "authenticated"
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)))
  WITH
    CHECK
    (((status = 'draft'::text) AND (is_opening_count = false) AND (posted_by IS NULL) AND (posted_at IS NULL) AND (transaction_id IS NULL) AND (NOT (posting_date IS DISTINCT FROM (
    SELECT s.posting_date
   FROM public.stocktakes s
  WHERE (s.id = stocktakes.id))))));

CREATE POLICY "Stocktakes: staff/admin read" ON "public"."stocktakes"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "Admin write store_settings" ON "public"."store_settings"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::text)))));

CREATE POLICY "Public read store_settings" ON "public"."store_settings"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Suppliers: admin write" ON "public"."suppliers"
  FOR ALL
  TO "authenticated"
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Suppliers: staff insert" ON "public"."suppliers"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));

CREATE POLICY "Suppliers: staff/admin read" ON "public"."suppliers"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "users_own_read" ON "public"."users"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = id));

CREATE POLICY "variant_barcodes: admin write" ON "public"."variant_barcodes"
  FOR ALL
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "variant_barcodes: staff insert" ON "public"."variant_barcodes"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));

CREATE POLICY "variant_barcodes: staff update" ON "public"."variant_barcodes"
  FOR UPDATE
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));

CREATE POLICY "variant_barcodes: staff/admin read" ON "public"."variant_barcodes"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "VariantCosts: admin read" ON "public"."variant_costs"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "VariantCosts: admin write" ON "public"."variant_costs"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));

CREATE POLICY "VarOptValues: admin/staff write" ON "public"."variant_option_values"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));

CREATE POLICY "VarOptValues: public read" ON "public"."variant_option_values"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Wishlists: own" ON "public"."wishlists"
  FOR ALL
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "SiteAssets: admin delete" ON "storage"."objects"
  FOR DELETE
  TO PUBLIC
  USING (((bucket_id = 'site-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text))))));

CREATE POLICY "SiteAssets: admin insert" ON "storage"."objects"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((bucket_id = 'site-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text))))));

CREATE POLICY "SiteAssets: admin update" ON "storage"."objects"
  FOR UPDATE
  TO PUBLIC
  USING (((bucket_id = 'site-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text))))));

CREATE POLICY "SiteAssets: public read" ON "storage"."objects"
  FOR SELECT
  TO PUBLIC
  USING ((bucket_id = 'site-assets'::text));

COMMENT ON COLUMN "public"."counter_sales"."payment_method" IS 'DEPRECATED: Preserved for read compatibility; authoritative tender settlements live in counter_sale_payments.';

COMMENT ON EXTENSION "pg_trgm" IS 'text similarity measurement and index searching based on trigrams';

COMMENT ON EXTENSION "unaccent" IS 'text search dictionary that removes accents';

COMMENT ON TABLE "public"."counter_sale_payments" IS 'Settlement rows per tender method for counter sales. Immutable after insert. A refund settles against original tenders per leg; voided sales keep their payment rows.';

GRANT EXECUTE ON FUNCTION "public"."chk_counter_sale_payments_sum"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."chk_counter_sale_payments_sum"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."chk_counter_sale_payments_sum"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."chk_counter_sale_payments_sum"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."chk_counter_sales_has_payments"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."chk_counter_sales_has_payments"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."chk_counter_sales_has_payments"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."chk_counter_sales_has_payments"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."counter_sale_json"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."counter_sale_json"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."counter_sale_json"(uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."decrement_order_stock"(uuid, jsonb, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."decrement_order_stock"(uuid, jsonb, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."decrement_order_stock"(uuid, jsonb, uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."decrement_stock_safe"(uuid, numeric, uuid, text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."decrement_stock_safe"(uuid, numeric, uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."decrement_stock_safe"(uuid, numeric, uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."decrement_stock_safe"(uuid, numeric, uuid, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."enforce_role_immutability"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."enforce_role_immutability"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."enforce_role_immutability"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."enforce_role_immutability"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."ensure_an_admin_remains"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."ensure_an_admin_remains"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."ensure_an_admin_remains"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."ensure_an_admin_remains"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."find_auth_user_by_phone"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."find_auth_user_by_phone"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."find_auth_user_by_phone"(text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fn_update_search_text"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."fn_update_search_text"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."fn_update_search_text"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fn_update_search_text"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."fulfil_reservation"(uuid, uuid, numeric) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."fulfil_reservation"(uuid, uuid, numeric) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fulfil_reservation"(uuid, uuid, numeric) TO "service_role";

REVOKE ALL ON FUNCTION "public"."get_dead_stock_signals"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_dead_stock_signals"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_dead_stock_signals"(integer) TO "service_role";

REVOKE ALL ON FUNCTION "public"."get_low_stock_signals"(text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_low_stock_signals"(text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_low_stock_signals"(text, text) TO "service_role";

REVOKE ALL ON FUNCTION "public"."get_margin_report"(timestamp WITH time zone, timestamp WITH time zone, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_margin_report"(timestamp WITH time zone, timestamp WITH time zone, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_margin_report"(timestamp WITH time zone, timestamp WITH time zone, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."get_reorder_suggestions"(integer, integer, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_reorder_suggestions"(integer, integer, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_reorder_suggestions"(integer, integer, integer) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."increment_stock"(uuid, numeric, uuid, text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."increment_stock"(uuid, numeric, uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."increment_stock"(uuid, numeric, uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."increment_stock"(uuid, numeric, uuid, text) TO "service_role";

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."orders_compute_total"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."orders_compute_total"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."orders_compute_total"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."orders_compute_total"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."post_counter_sale"(jsonb, text, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_counter_sale"(jsonb, text, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_counter_sale"(jsonb, text, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."post_goods_receipt"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_goods_receipt"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_goods_receipt"(uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."post_pending_counter_sale"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_pending_counter_sale"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_pending_counter_sale"(uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."post_stocktake"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_stocktake"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."post_stocktake"(uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."rebuild_on_hand"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."rebuild_on_hand"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."rebuild_on_hand"(uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."recompute_variant_cost"(uuid, timestamp WITH time zone) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."recompute_variant_cost"(uuid, timestamp WITH time zone) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."recompute_variant_cost"(uuid, timestamp WITH time zone) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."refuse_users_truncate"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."refuse_users_truncate"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."refuse_users_truncate"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."refuse_users_truncate"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."reverse_goods_receipt"(uuid, uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."reverse_goods_receipt"(uuid, uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."reverse_goods_receipt"(uuid, uuid, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."search_products"(text, text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."search_products"(text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."search_products"(text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."search_products"(text, text) TO "service_role";

REVOKE ALL ON FUNCTION "public"."set_order_delivery_fee"(uuid, uuid, numeric) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_order_delivery_fee"(uuid, uuid, numeric) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_order_delivery_fee"(uuid, uuid, numeric) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."set_product_stock_safe"(uuid, numeric, uuid, text, text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."set_product_stock_safe"(uuid, numeric, uuid, text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_product_stock_safe"(uuid, numeric, uuid, text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_product_stock_safe"(uuid, numeric, uuid, text, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."set_user_role"(uuid, uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_user_role"(uuid, uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_user_role"(uuid, uuid, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."set_variant_stock_safe"(uuid, numeric, uuid, text, text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."set_variant_stock_safe"(uuid, numeric, uuid, text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_variant_stock_safe"(uuid, numeric, uuid, text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_variant_stock_safe"(uuid, numeric, uuid, text, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_apply_stock_movement"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_apply_stock_movement"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_apply_stock_movement"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_apply_stock_movement"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."trg_capture_stocktake_line_snapshot"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."trg_capture_stocktake_line_snapshot"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_capture_stocktake_line_snapshot"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_capture_stocktake_line_snapshot"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_capture_stocktake_line_snapshot"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_counter_sale_payments_immutable"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_counter_sale_payments_immutable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_counter_sale_payments_immutable"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_counter_sale_payments_immutable"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_staff_price_update"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_guard_staff_price_update"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_staff_price_update"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_staff_price_update"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_stocktake_lines_track_stock"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_guard_stocktake_lines_track_stock"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_stocktake_lines_track_stock"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_stocktake_lines_track_stock"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_track_stock_change"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_guard_track_stock_change"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_track_stock_change"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_track_stock_change"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_variant_on_hand_update"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_guard_variant_on_hand_update"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_variant_on_hand_update"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_variant_on_hand_update"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_variant_uom_immutable"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_guard_variant_uom_immutable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_variant_uom_immutable"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_guard_variant_uom_immutable"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trg_stock_movements_immutable"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trg_stock_movements_immutable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_stock_movements_immutable"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trg_stock_movements_immutable"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."update_product_search_vector"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."update_product_search_vector"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_product_search_vector"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_product_search_vector"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."verify_stock_integrity"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."verify_stock_integrity"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."verify_stock_integrity"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."void_counter_sale"(uuid, text, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."void_counter_sale"(uuid, text, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."void_counter_sale"(uuid, text, uuid) TO "service_role";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."counter_sale_number_seq" TO "anon", "authenticated";

REVOKE ALL ON SEQUENCE "public"."counter_sale_number_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."counter_sale_number_seq" TO "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."counter_sale_number_seq" TO "service_role";

REVOKE ALL ON TABLE "public"."admin_inbox_seen" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."admin_inbox_seen" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."admin_inbox_seen" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."audit_log" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."audit_log" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."audit_log" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."audit_log" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."banners" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."banners" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."banners" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."banners" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."brand_entries" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."brand_entries" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."brand_entries" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."brand_entries" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bundle_lines" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."bundle_lines" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bundle_lines" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bundle_lines" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bundles" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."bundles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bundles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bundles" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cart_items" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."cart_items" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cart_items" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cart_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."categories" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."categories" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."categories" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."categories" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."category_translations" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."category_translations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."category_translations" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."category_translations" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."comments" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."comments" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."comments" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."comments" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sale_lines" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."counter_sale_lines" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sale_lines" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sale_lines" TO "service_role";

REVOKE ALL ON TABLE "public"."counter_sale_payments" FROM "authenticated";

GRANT SELECT ON TABLE "public"."counter_sale_payments" TO "authenticated";

REVOKE ALL ON TABLE "public"."counter_sale_payments" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sale_payments" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sale_payments" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sales" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."counter_sales" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sales" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."counter_sales" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupon_usages" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."coupon_usages" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupon_usages" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupon_usages" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupons" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."coupons" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupons" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupons" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_costs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."goods_receipt_costs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_costs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_costs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_line_costs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."goods_receipt_line_costs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_line_costs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_line_costs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_lines" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."goods_receipt_lines" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_lines" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipt_lines" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipts" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."goods_receipts" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipts" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goods_receipts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."notifications" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_items" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."order_items" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_items" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_status_history" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."order_status_history" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_status_history" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."order_status_history" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."orders" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."orders" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."orders" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."orders" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."otp_requests" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."otp_requests" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."otp_requests" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."otp_requests" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."page_translations" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."page_translations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."page_translations" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."page_translations" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."pages" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."pages" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."pages" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."pages" TO "service_role";

REVOKE ALL ON TABLE "public"."payment_methods" FROM "authenticated";

GRANT SELECT ON TABLE "public"."payment_methods" TO "authenticated";

REVOKE ALL ON TABLE "public"."payment_methods" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."payment_methods" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."payment_methods" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_categories" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_categories" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_categories" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_categories" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_images" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_images" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_images" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_images" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_option_types" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_option_types" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_option_types" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_option_types" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_option_values" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_option_values" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_option_values" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_option_values" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_translations" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_translations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_translations" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_translations" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variants" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_variants" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variants" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variants" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."products" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."products" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."products" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."products" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reservations" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."reservations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reservations" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reservations" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."site_settings" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."site_settings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."site_settings" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."site_settings" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."size_guides" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."size_guides" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."size_guides" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."size_guides" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stock_movement_costs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stock_movement_costs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stock_movement_costs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stock_movement_costs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stock_movements" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stock_movements" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stock_movements" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stock_movements" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_line_snapshots" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stocktake_line_snapshots" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_line_snapshots" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_line_snapshots" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_lines" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stocktake_lines" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_lines" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_lines" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_opening_costs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stocktake_opening_costs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_opening_costs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_opening_costs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_resolutions" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stocktake_resolutions" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_resolutions" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktake_resolutions" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktakes" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."stocktakes" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktakes" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."stocktakes" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."store_settings" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."store_settings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."store_settings" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."store_settings" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suppliers" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."suppliers" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suppliers" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."suppliers" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "anon";

REVOKE ALL ON TABLE "public"."users" FROM "authenticated";

REVOKE ALL ("default_address") ON TABLE "public"."users" FROM "authenticated";

GRANT UPDATE ("default_address") ON TABLE "public"."users" TO "authenticated";

REVOKE ALL ("full_name") ON TABLE "public"."users" FROM "authenticated";

GRANT UPDATE ("full_name") ON TABLE "public"."users" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."users" TO "authenticated";

REVOKE ALL ON TABLE "public"."users" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_barcodes" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."variant_barcodes" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_barcodes" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_barcodes" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_costs" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."variant_costs" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_costs" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_costs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_option_values" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."variant_option_values" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_option_values" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."variant_option_values" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wishlists" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."wishlists" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wishlists" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wishlists" TO "service_role";

REVOKE ALL ON TABLE "public"."product_variant_availability" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variant_availability" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variant_availability" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variant_public_availability" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."product_variant_public_availability" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variant_public_availability" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."product_variant_public_availability" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reservations_view" TO "authenticated";

REVOKE ALL ON TABLE "public"."reservations_view" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reservations_view" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."reservations_view" TO "service_role";

