# Custom shop domains in v1

A shop owner connects a domain they own, such as `gulnar.az`, to their store. Ilkin made this a v1 feature on
2026-12-13. This note says what already exists, the recommended approach, the owner's steps and what is left to
build. Only stores on our top plan (Pro) get it, not Start or Biznes and not during the free trial. Rule: `docs/business-rules.md` §1. Earlier design: `docs/archive/design-notes/multi-tenancy-t4-t5.md` §4b.

## What exists (built in T4, PR 3)

- `store_domains(hostname, is_primary, verified_at, verify_token)`; a hostname belongs to one store, one primary per
  store. `/public/store-by-host` answers only for verified rows, and the storefront picks the store from it.
- `lib/custom-domain.ts`: hostname checks (no platform domain, no `*.vercel.app`, no IP), our TXT proof at
  `_shop-verify.<host>`, Vercel add, config check and remove. CORS allows verified domains (`lib/store-origins.ts`).
- Routes are super-admin only (`/api/platform/store-domains`). Owners cannot add a domain themselves yet.

## Recommended approach

The storefront stays on Vercel and the owner's domain is added to the same Vercel project through its API. The API
host (Railway; the owner keeps it on the Hobby plan after the trial ends about 2027-01-03) does not take part: the browser calls the API at
its own address, and CORS already accepts verified domains. Only the robots and sitemap rewrites in `vercel.json`
name the API host.

Vercel issues and renews a free certificate for each domain by itself once DNS points at it. Routing needs nothing
new: every host reaches the same SPA, which asks `store-by-host` which store it is.

### The owner's steps (Admin, Settings, Domain)

1. Buy the domain at any registrar. A `.az` domain needs a passport or company number and takes 3 days to 2 weeks
   to register; DNSSEC is not offered for `.az`.
2. Type the domain in admin. We add both `gulnar.az` and `www.gulnar.az`; `www` redirects to the other one.
3. Admin shows the records to add, with copy buttons: an `A` record for `gulnar.az`, a `CNAME` for `www`, and our
   `TXT` record `_shop-verify.gulnar.az`. The `A` and `CNAME` values are read from Vercel for each domain
   (`GET /v6/domains/{domain}/config`, the entry with `rank: 1`), never typed into the code, because Vercel says they
   can differ per project. A `TXT` at `_vercel.gulnar.az` is shown only when Vercel answers `verified: false`, which
   happens when the domain is already in another Vercel account.
4. The owner presses "Check". Status: waiting for DNS, then issuing the certificate, then active. DNS can take up to
   24 to 48 hours. There is no background check: the owner presses again, in line with "nothing runs by itself".
5. When active, the domain becomes the store's primary host: canonical links, sitemap and links in WhatsApp
   messages use it. The platform subdomain keeps working and points its canonical at the primary.

Removing the domain takes it off Vercel; the store keeps its platform subdomain. If the owner's domain lapses, the
subdomain still works.

## Hosting options

| Option | `gulnar.az` without www | Cost | Notes |
|---|---|---|---|
| Vercel Pro (chosen; Ilkin will turn it on) | Yes, `A` record | $20 a month per developer seat | Unlimited domains (soft limit 100,000). API: 100 adds and 50 verifications an hour per team |
| Vercel Hobby (today) | Yes | Free | 50 domains per project, and the terms allow only personal or non-commercial use, so paying shops need Pro |
| Cloudflare Pages with Cloudflare for SaaS | Only with apex proxying, which is not in the free plan | 100 hostnames free, then $0.10 each | Owners would have to use `www`; moving the storefront means redoing the rewrites |

## Left to build for v1

1. Owner routes under `/api/admin/domain`, owner only, reusing `lib/custom-domain.ts`: one domain and its `www` per
   store, refused unless the store is on our Pro plan (trial, Start and Biznes are refused). After a move down from Pro the
   domain keeps working until the paid month ends, then it is removed and the subdomain becomes the primary host; admin
   shows the end date. One Vercel Pro account covers every store's domain; traffic over
   Pro's included usage is billed extra.
2. Read the DNS values from the Vercel config call and the `verification` list from the add call, and handle
   `verified: false` (today it is ignored).
3. Add the `www` pair with a Vercel redirect to the primary.
4. Admin screen: records with copy buttons, Check button, status, and a hint when the certificate fails (a `CAA`
   record must allow `letsencrypt.org`). Text in AZ, RU and EN.
5. Primary host in canonical, sitemap and WhatsApp order links. Done 2026-12-14: sitemap and canonical use it;
   WhatsApp messages carry no links.
6. `VERCEL_TOKEN`, `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID` on the API host. The token never reaches the browser.

## Risks

- DNS mistakes will be the main support cost. The admin screen has to show each record as the registrar's panel
  names it, and say what "waiting" means.
- Sessions are per host, so a customer who moves from the subdomain to the domain signs in again (§4b point 6).

## Not verified

- Prices of local `.az` registrars and whether each one offers a DNS panel. Without one, the owner can point the
  nameservers at a free DNS host and add the records there.
- Whether the Vercel Pro trial limits domains.
