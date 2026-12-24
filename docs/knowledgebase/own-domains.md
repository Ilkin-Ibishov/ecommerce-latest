# Own shop domains on Cloudflare for SaaS (#415)

A Pro shop connects its own domain (`gulnar.az`) and its `www`. Both become **custom hostnames** on the Cloudflare
zone `satio.website`, which serves the storefront Worker. Code: `artifacts/api-server/src/lib/platform/own-domain-cloudflare.ts`,
routes `artifacts/api-server/src/routes/admin/domain.ts`. Earlier Vercel design: `docs/archive/design-notes/custom-domains.md`.

## Cost
Cloudflare for SaaS on the Free zone plan: 100 custom hostnames included, then $0.10 a hostname a month, at most
50,000 (developers.cloudflare.com, Cloudflare for SaaS, Plans, read 2026-12-23). Each shop uses 2 (apex and `www`),
so 50 shops fit in the free part. Turning the feature on asks for a payment method. On 2026-12-16 the account
`64b750e0…` refused it because of an outstanding balance (#415 comment).

## Setup (owner, once per zone)
1. Cloudflare dashboard, zone `satio.website`, **SSL/TLS > Custom Hostnames**: **Enable** (asks for a payment method).
2. **DNS > Records**: add `AAAA` `customers` → `100::`, **Proxied**. On the same page, set **Fallback Origin** to
   `customers.satio.website` and wait until it shows **Active**.
3. **Workers Routes** (zone `satio.website`): add `*/*` → `satio-storefront`. The existing, more specific routes
   (`*.satio.website/*`, `test.satio.website/*`, `*.test.satio.website/*`) keep winning for platform hosts. To try an
   own domain on test, add `<that domain>/*` and `www.<that domain>/*` → `satio-storefront-test`.
4. **My Profile > API Tokens > Create Token**, custom: permission **Zone > SSL and Certificates > Edit**, zone
   resources **Include > Specific zone > satio.website**.
5. Railway, service `api`, Variables (test and prod): `CF_SAAS_API_TOKEN` (the token), `CF_SAAS_ZONE_ID`
   (`4523b8528771bfcd4d2345d1f2ab17a8`), `CF_SAAS_CNAME_TARGET` (`customers.satio.website`). Redeploy the API.
   Remove `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` if set.

Without the three variables, Check answers `hosting_not_configured` and the owner sees "Hosting is not connected yet".

## The shop owner's records
- `TXT _shop-verify.<domain>` = our token (proves the domain is theirs).
- `CNAME <domain>` and `CNAME www.<domain>` → `customers.satio.website`. The apex needs CNAME flattening, ALIAS or
  ANAME at their DNS host; apex proxying with an `A` record is Enterprise only. Without it they move their DNS to a
  free host such as Cloudflare. Certificates use HTTP validation, so no other record is needed.

Check states: `waiting_for_txt` → `waiting_for_dns` (Cloudflare does not see the CNAME) → `issuing_certificate` →
`active` (both hosts active; the apex becomes the primary host). `hosting_error`: blocked host or a certificate that
timed out; pressing Check again restarts the certificate. `www` is sent to the apex by the Worker (301 on Worker
paths) and by the storefront on load.

## Not verified
The API calls follow Cloudflare's documentation and are unit-tested with fakes; nothing has run against the live zone,
because Cloudflare for SaaS is not on yet.
