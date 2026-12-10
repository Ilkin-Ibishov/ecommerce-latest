# Launch smoke test (#168)

`launch-smoke.mjs` walks the launch path over HTTP: sign up a fresh store, owner OTP sign-in on the subdomain,
create a product with a photo, customer OTP sign-in, cash-on-delivery order, owner status change, order
notification row, stock decrease, and an unknown subdomain. With `SMOKE_BROWSER=1` it also opens the unknown
subdomain and the new store in Chromium (needs wildcard DNS, so use it against the test site, not localhost).
It changes no app code and is not part of CI: it needs a live API with Supabase credentials, and each run
uses up one owner phone (sign-up allows a phone once).

Run (from `artifacts/store`):

    pnpm smoke:launch            # reads the SMOKE_* variables below

| Variable | Meaning |
|---|---|
| `SMOKE_API_URL` | API origin, default `http://localhost:5000` |
| `SMOKE_PLATFORM_DOMAIN` | domain stores live under, e.g. `ilk-electronics.xyz` (required) |
| `SMOKE_OWNER_PHONE`, `SMOKE_CUSTOMER_PHONE` | two different `+994...` phones (required) |
| `SMOKE_OTP_CODE` | code to submit, default `999999` (non-production bypass) |
| `SMOKE_OTP_PROMPT=1` | ask for each real WhatsApp code instead (test site, no bypass) |
| `SMOKE_SLUG` | store slug, default random `smoke...` |
| `SMOKE_BROWSER=1`, `SMOKE_SITE_SCHEME` | add the browser checks, scheme default `https` |
| `SMOKE_EXTRA_HOST` | a host that must keep working, e.g. `shop.ilk-electronics.xyz` |

Local run: the API needs `MULTI_TENANT_ACTIVATION=1`, `PLATFORM_DOMAIN`, `PUBLIC_API_URL` and control-plane
credentials set (`CONTROL_PLANE_SUPABASE_URL`, `CONTROL_PLANE_SUPABASE_SERVICE_KEY`, and the control-plane SQL of #137 applied); a store that stays "provisioning" cannot sign in. Use the bypass phones `+994550000002`/`+994550000003` (or phones in `DEV_LOGIN_PHONES`).
The test store stays behind; delete it from the platform admin. The script exits 1 if any step fails.
