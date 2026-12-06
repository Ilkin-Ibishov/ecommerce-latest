# CNT-013: Banner CTA URL is not validated; the suggested "/products" format leads to the homepage

Status: fixed
Severity: medium
Type: business
Area: Banners
Files: artifacts/api-server/src/routes/admin/schemas.ts:86-95, artifacts/store/src/pages/admin/BannersPage.tsx:230, artifacts/store/src/lib/i18n/messages/en.ts:823, artifacts/store/src/components/storefront/HeroCarousel.tsx:101-103, artifacts/store/src/App.tsx:281

## Problem
`cta_url` is any string (`z.string().nullable().optional()`), and `image_url` too. The storefront
uses a value that starts with `/` as-is, and prefixes anything else with `/${locale}/`. The admin
placeholder tells the owner to write `e.g. /products`. That becomes `href="/products"`, which matches
no route and hits the catch-all redirect to `/az`. External links (`https://…`) become
`/az/https://…` and break too. A value like `//other-site.example` starts with `/` and is used as a
protocol-relative link to another site.

## Evidence
```ts
// schemas.ts:91
cta_url: z.string().nullable().optional(),
// HeroCarousel.tsx:103
href={banner.cta_url.startsWith("/") ? banner.cta_url : `/${locale}/${banner.cta_url.replace(/^\//, "")}`}
// en.ts:823
placeholderCtaUrl: "e.g. /products",
// App.tsx:281
<Route>{() => <Redirect to="/az" />}</Route>
```

## Impact
Promotional banners send customers to the homepage instead of the promoted page, and nothing tells
the owner. Campaign clicks are wasted.

## Fix
Define one rule and enforce it in both places. Accept a locale-less internal path (`products`,
`category/x`) or an `https://` URL. In `CreateBannerSchema`, refine `cta_url`/`image_url` (reject `//`,
`javascript:` and other non-https schemes). In `HeroCarousel`, use an internal path as
`/${locale}/${path}` (stripping a leading `/`), and render `https://` as an external `<a>`. Fix the
placeholder text in all three dictionaries.

## Acceptance
- A banner saved with `/products` links to `/{locale}/products` on the storefront.
- The API rejects `//evil.example` and `javascript:alert(1)` with 400.
- An `https://` CTA opens the external URL.

## Resolution
- **Commit:** `880170b`
- **Changes:**
  - Added `isSafeBannerUrl` validation in both `artifacts/api-server/src/routes/admin/banners.ts` (`POST`/`PATCH` returning 400 on invalid `cta_url` or `image_url`) and `artifacts/store/src/pages/admin/BannersPage.tsx` (blocking save with inline modal error and previewing locale-resolved path). Rejects `javascript:`, `data:`, `vbscript:`, protocol-relative `//...`, and non-http(s) schemes while allowing safe relative paths (`/...`) and `http(s)://` URLs.
  - Added `formatStorefrontCtaUrl` in `artifacts/api-server/src/routes/banners.ts` (`GET /banners`) to strip leading `/` from non-locale-prefixed relative paths (e.g. `/products` → `products`) and reject unsafe URLs, ensuring `HeroCarousel` resolves `/${locale}/products` instead of misrouting to the homepage (without modifying `HeroCarousel.tsx` or `messages/*.ts`, which are outside Wave 2B CNT scope).
- **Tests:** `artifacts/store/src/__tests__/cnt-wave2b-medium.test.ts` (CNT-013 scheme/protocol-relative rejection on API & UI and storefront `/products` normalization).
