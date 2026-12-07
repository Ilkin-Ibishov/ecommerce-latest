# Design note: self-serve activation after sign-up, and pricing on the landing

Status: approved by delegation (Ilkin 2026-12-07, "decide and continue"). Builds on `platform-landing-signup.md` §6.

## 1. Problem
Sign-up (PR 88) only reserves a store: it stays `provisioning`, the owner gets no login and the landing says "we will contact you".
No sale is automatic until the owner can reach an admin panel. Prices on the landing (49/99/179) are the old placeholders.

## 2. Change
1. **Activation inline.** After the reservation succeeds, `POST /api/public/signup` runs the existing provisioning
   steps (`buildSteps` + `runProvisioning`: seed, domain, owner, register, smoke, activate). It is gated by the existing
   `MULTI_TENANT_ACTIVATION=1` flag, so nothing changes until Ilkin turns it on (store RLS PR 164 must be live first).
   - Flag off: today's behaviour, response `status: "provisioning"`.
   - Flag on and all steps pass: `status: "active"`, the landing links to `https://<slug>.<domain>/admin` and tells the owner to sign in with the WhatsApp code.
   - A step fails: the reservation stays (rerunnable via `/api/platform/store-activation/:id`), response is still 201 with `status: "provisioning"`, the error is logged. The owner is never shown an error for a store that exists.
2. **Pricing (config only).** Start 19, Business 49, Pro 99 AZN per month; yearly = 10 months (2 free); 14-day trial;
   no commission. Limits from the pricing research: stores 1/1/3, products 200/1000/unlimited, staff 2/5/15.
   `limits` becomes a shared helper; `products: 0` means unlimited. Yearly price is derived (price x 10), so config keeps one number.
3. Landing copy (AZ/RU): yearly line, "no commission" line, success message for active stores.

## 3. Trade-offs
- Activation runs inside the request (a few queries, no cache or job needed at tens of sign-ups a day). If it ever exceeds the proxy timeout, move it to a queue. Not now.
- Trial is not enforced in code yet: no `trial_ends_at` column exists. The control-plane row starts as `trialing`. Enforcement and billing are a separate task.
- Plan choice at sign-up is not collected: every store starts on the trial; picking a plan belongs with billing.

## Blocked / Assumptions / Not verified
- Blocked: nothing.
- Assumption: the owner can sign in on the new subdomain by OTP (per-store auth slice 1/2 is on the host DB per project notes).
- Not verified: end-to-end against the hosted DB (integration tier runs in CI only); the Vercel host rewrite for new subdomains.
