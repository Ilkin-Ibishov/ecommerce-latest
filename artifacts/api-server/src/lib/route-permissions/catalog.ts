// #538 (docs/design-notes/rbac-v1.md Appendix A): Products, images, brands, bundles, barcodes, categories, reviews, coupons and storefront pages.
// "METHOD /path" → permission expression ("a|b" any of, "a+b" all of, "OWNER", "TEAM"). Re-exported by
// ../route-permissions.ts; one entry per route.
export const CATALOG_ROUTES: Record<string, string> = {
  // admin/banners.ts
  "GET /admin/banners": "storefront.view",
  "POST /admin/banners": "storefront.manage",
  "PATCH /admin/banners/:id": "storefront.manage",
  "DELETE /admin/banners/:id": "storefront.manage",
  // admin/barcodes.ts
  "GET /admin/barcodes/lookup": "products.view",
  "POST /admin/barcodes/generate": "products.manage",
  "POST /admin/variants/:id/barcode/generate": "products.manage",
  "POST /admin/barcodes/labels": "products.manage",
  // admin/brands-management.ts
  "GET /admin/brands": "products.view",
  "POST /admin/brands": "products.manage",
  "PATCH /admin/brands/reorder": "products.manage",
  "PATCH /admin/brands/:id": "products.manage",
  "DELETE /admin/brands/:id": "products.manage",
  // admin/bundles.ts
  "GET /admin/bundles": "products.view",
  "POST /admin/bundles": "products.manage",
  "PUT /admin/bundles/:id": "products.manage",
  "DELETE /admin/bundles/:id": "products.manage",
  // admin/categories.ts
  "POST /admin/categories": "products.manage|stock.manage",
  "PUT /admin/categories/reorder": "products.manage|stock.manage",
  "PATCH /admin/categories/:id": "products.manage|stock.manage",
  "DELETE /admin/categories/:id": "products.manage",
  // admin/comments.ts
  "GET /admin/comments": "reviews.moderate",
  "PATCH /admin/comments/:id": "reviews.moderate",
  "DELETE /admin/comments/:id": "reviews.moderate+storefront.manage",
  // admin/coupons.ts
  "GET /admin/coupons": "coupons.view",
  "POST /admin/coupons": "coupons.manage",
  "PATCH /admin/coupons/:id": "coupons.manage",
  "DELETE /admin/coupons/:id": "coupons.manage",
  // admin/products-bulk.ts
  "PATCH /admin/products/bulk-flag": "products.manage",
  "DELETE /admin/products/bulk": "products.manage",
  // admin/products-create.ts
  "POST /admin/products": "products.manage",
  // admin/products-duplicate.ts
  "POST /admin/products/:id/duplicate": "products.manage",
  // admin/products-import.ts
  "POST /admin/products/import": "products.manage",
  // admin/products-list.ts
  "GET /admin/products": "products.view",
  // admin/products-pricing.ts
  "PATCH /admin/products/:id/price": "products.manage",
  "PATCH /admin/products/:id/stock": "stock.adjust",
  // admin/products-upload.ts
  "POST /admin/upload": "products.manage",
  // admin/products-write.ts
  "PATCH /admin/products/:id": "products.manage",
  "DELETE /admin/products/:id": "products.manage",
  // pages-admin-read-create.ts
  "GET /admin/pages": "storefront.view",
  "GET /admin/pages/:id": "storefront.view",
  "POST /admin/pages": "storefront.manage",
  // pages-admin-write.ts
  "PATCH /admin/pages/:id": "storefront.manage",
  "DELETE /admin/pages/:id": "storefront.manage",
  // pages-translations.ts
  "PUT /admin/pages/:id/translations/:locale": "storefront.manage",
  // product-images-crud.ts
  "GET /admin/products/:id/images": "products.view",
  "POST /admin/products/:id/images": "products.manage",
  // product-images-manage.ts
  "PATCH /admin/products/:id/images/reorder": "products.manage",
  "DELETE /admin/products/:id/images/:imageId": "products.manage",
  // product-images-search.ts
  "POST /admin/products/:id/images/search": "products.manage",
  "POST /admin/products/:id/images/barcode": "products.manage",
  // product-images-upload.ts
  "POST /admin/products/:id/images/upload": "products.manage",
};
