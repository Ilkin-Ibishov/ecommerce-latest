# Own shop domains on Cloudflare for SaaS (#415)

A Pro shop connects its own domain (`gulnar.az`) and its `www`. Both become **custom hostnames** on the Cloudflare
zone `satio.website`, which serves the storefront Worker. Code: `artifacts/api-server/src/lib/platform/own-domain-cloudflare.ts`,
routes `artifacts/api-server/src/routes/admin/domain.ts`, owner screen Settings › Own domain (`/admin/domain`,
`artifacts/store/src/pages/admin/DomainPage.tsx`; design: canvas artboard AdminDomain). Earlier Vercel design: `docs/archive/design-notes/custom-domains.md`.

## Cost
Cloudflare for SaaS on the Free zone plan: 100 custom hostnames included, then $0.10 a hostname a month, at most
50,000 (developers.cloudflare.com, Cloudflare for SaaS, Plans, read 2026-12-23). Each shop uses 2 (apex and `www`),
so 50 shops fit in the free part. Turning the feature on asks for a payment method (enabled on 2026-12-24, no paid
upgrade).

## Setup (owner, once per zone)
Done on 2026-12-24 for the zone and Railway `ecommerce-test` → `test` (not `satio-prod` yet). Dashboard paths as seen then.
1. Zone `satio.website`, **SSL/TLS > Custom Hostnames**: **Enable**. This opens a `$0/month` checkout
   (`/checkout/payment`) with a payment method and the overage terms; the controls appear after it.
2. **DNS > Records**: add `AAAA` `customers` → `100::`, **Proxied**. Then on **SSL/TLS > Custom Hostnames** set
   **Fallback Origin** to `customers.satio.website` and wait until it shows **Active**.
3. **Workers Routes** (zone sidebar, `/satio.website/workers`): add `*/*` → `satio-storefront`. The existing, more
   specific routes (`*.satio.website/*`, `test.satio.website/*`, `*.test.satio.website/*`) keep winning for platform
   hosts. To try an own domain on test, add `<that domain>/*` and `www.<that domain>/*` → `satio-storefront-test`.
4. **My Profile > API Tokens > + Create token > Start from scratch (Custom) > Start with a Zone policy**: permission
   **Zone > SSL and Certificates > Edit**, resource type **Specific zone > satio.website**. Token name in use:
   `satio-saas-custom-hostnames`.
5. Railway, service `api`, Variables: `CF_SAAS_API_TOKEN` (the token), `CF_SAAS_ZONE_ID`
   (`4523b8528771bfcd4d2345d1f2ab17a8`), `CF_SAAS_CNAME_TARGET` (`customers.satio.website`). Redeploy the API.
   Remove `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` if set. Prod: repeat on `satio-prod` before launch.

Without the three variables, Check answers `hosting_not_configured` and the owner sees "Hosting is not connected yet".

## The shop owner's records
- `TXT _shop-verify.<domain>` = our token (proves the domain is theirs).
- `CNAME <domain>` and `CNAME www.<domain>` → `customers.satio.website`. The apex needs CNAME flattening, ALIAS or
  ANAME at their DNS host; apex proxying with an `A` record is Enterprise only. Without it they move their DNS to a
  free host such as Cloudflare. Certificates use HTTP validation, so no other record is needed.

Check states: `waiting_for_txt` → `waiting_for_dns` (Cloudflare does not see the CNAME) → `issuing_certificate` →
`active` (both hosts active; the apex becomes the primary host). `hosting_error`: blocked host or a certificate that
timed out; pressing Check again restarts the certificate. `active_www`: www works but the apex record does not, so
`www.<domain>` becomes primary (a `store_domains` row) and the owner forwards the apex to it at the registrar; a later
Check with the apex working makes the apex primary. Each half redirects to the primary one (Worker and storefront).

## Not verified
On 2026-12-24 the exact create (`POST`), read, certificate retry (`PATCH`) and delete calls of
`own-domain-cloudflare.ts` ran against the live zone with the scoped token: a test hostname was created as `pending`
and deleted. Not yet seen end to end: a real domain going `active` over HTTPS. That needs a domain whose DNS we can
edit and a store with a paid Pro period on test.
