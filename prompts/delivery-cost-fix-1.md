# Delivery cost — fix round 1

Read `AGENTS.md`, `artifacts/api-server/AGENTS.md` and `artifacts/store/AGENTS.md`. Branch
`delivery-fix-1` (cut from `phase/delivery-cost`); it is checked out. Commit there only. Never
commit to `main`. Do not touch any Supabase project and do not run SQL.

An adversarial audit of this branch against `docs/tasks/delivery-cost-at-confirmation.md` found the
defects below. Five changes, one commit each. Nothing else: no refactor nearby, no renames beyond
item 1. If a name or a fact below is wrong against the code, stop on that item and say so in the
notes — do not guess a different fix.

## 1. The migrations cannot apply to a database that has dispatched orders, and sort too early

- `supabase/migrations/20261118140200_orders_fee_before_dispatch.sql` adds
  `chk_orders_fee_before_dispatch` as a plain CHECK. It validates every existing row, and every
  existing order has a NULL fee, so any database holding one `courier_assigned`, `shipped` or
  `delivered` order aborts with 23514. Spec §9.3 requires **`NOT VALID`**. Append it, and fix the
  file's comment ("Valid table check") to say why it is `NOT VALID`.
- The four files `20261118140000…`–`20261118140300…` sort before
  `20261118150000_users_keep_one_admin_hardening.sql`, already on `main` and applied. Rename them,
  keeping their order and the rest of each name, to `20261118170000`, `20261118170100`,
  `20261118170200`, `20261118170300` (`git mv`). Update every reference to the old names
  (`grep -rn "2026111814" .` outside `node_modules`), including `scripts/audit/check-invariants.mjs`
  and tests. These files are not applied anywhere yet; renaming them is safe.

## 2. A fee set while the order is `pending` never reaches the customer; re-saves repeat it

`routes/admin/orders.ts`, `PATCH /admin/orders/:id/status`: `delivery_fee_set` is queued only when
the effective status is past `pending`. The admin UI (`OrderDetailPage.tsx`) saves the fee and the
status as two separate requests, so "fee 7.50 while pending, then pending → courier_assigned" sends
only the plain courier message. The courier then collects an amount the customer never heard —
the failure §5 exists to prevent. And re-saving an unchanged fee queues a duplicate message.

Change the rule to: when this request **changes** the stored fee (old value ≠ new value, compared
in qəpik, NULL counts as a value), the customer is told the fee and the new total exactly once —
by the `phone_verified` message if this same request moves the order to `phone_verified`,
otherwise by `delivery_fee_set`, whatever the status. A request that writes the same fee sends no
fee message. Read the old fee from the row the route already loads; do not add a query.

## 3. Customer-facing amounts that do not add up

- **Order-time WhatsApp.** `routes/orders.ts` passes `total: totalAzn`, which already includes the
  fee when the shop has a flat fee, and `lib/whatsapp.ts` `sendWhatsAppOrderConfirmed` labels that
  figure as the goods amount and always adds "Çatdırılma: təsdiq zamanı bildirilir". With 50 AZN
  goods and a 5 AZN flat fee the customer reads "55 ₼ goods, delivery told later". Pass goods and
  fee separately. Fee NULL: the §13 text as today. Fee known: `🚚 Çatdırılma: ${fee} ₼` (or
  `pulsuz` for 0) and `💵 Yekun: ${total} ₼ — çatdırılmada nağd`, the same lines the
  `phone_verified` message uses — reuse them, do not write a second formatter.
- **Confirmation screen.** `CheckoutPage.tsx` shows `Checkout.courierWillCall` ("You will pay
  {amount} AZN cash on delivery") with the goods total while the fee is NULL. When the server's
  `delivery_fee` is null, use a new key `Checkout.courierWillCallGoods` — az: "Kuryer sizinlə
  əlaqə saxlayacaq. Məhsulların məbləği {amount} AZN; çatdırılma haqqını təsdiq zamanı
  bildiririk.", ru: "Курьер свяжется с вами. Сумма товаров {amount} AZN; стоимость доставки
  сообщим при подтверждении.", en: "The courier will contact you. Goods total {amount} AZN; we tell
  you the delivery fee at confirmation." No digits in the key name or value beyond `{amount}`.
- **Order tracking page.** `OrderTrackingPage.tsx` keeps the `orderTotal` heading while the
  delivery row says "told at confirmation". Use the goods-amount label (§13, the key this branch
  already added) when the fee is null.

## 4. "Shown = charged" is bypassed when the page sent no fee

`routes/orders.ts`: the fee mismatch is checked only when `displayed_delivery_fee` is a number. A
page whose settings had not loaded shows "told at confirmation", omits the field, and the server
stores the flat fee and adds it to `total_azn`. Treat a missing `displayed_delivery_fee` as `null`
and answer the existing `409 total_changed` whenever it differs from the server's fee. In
`CheckoutPage.tsx`, on that 409 refetch the delivery settings bypassing the local cache before the
user retries, so the page cannot loop on a stale fee. Replace the 409 branch's hard-coded English
with an existing or new `Checkout.*` key in all three dictionaries.

## 5. Tests: one pollutes the project, some test nothing, one was weakened

- `artifacts/api-server/tests/serial/delivery-cost.serial.test.ts` sets
  `site_settings.delivery_fee_azn = 20` and never restores it; every later `POST /orders` in the CI
  project then gets a 20 AZN fee. Read the value first, restore it in `finally`/`afterAll`.
- The same file calls `/api/admin/metrics/overview`, which does not exist, inside `if (res.ok)`, so
  "revenue excludes the fee / NULL is not 0" is never asserted. Find the route that serves revenue
  (`grep -rn "router.get(\"/admin" artifacts/api-server/src/routes | grep -i metric`), call it,
  and assert unconditionally. The "order placed with NULL fee" test inserts into `orders` directly:
  place it through `POST /orders` the way `tests/orders.test.ts` does.
- Add a case for `POST /orders` answering `409 total_changed` when `displayed_delivery_fee` differs
  (item 4), and one for item 2: a fee written while `pending` queues one `delivery_fee_set`, the
  same fee written again queues none (read how the existing tests observe queued notifications).
- `artifacts/store/src/__tests__/i18n-consistency.test.ts`: this branch rewrote "all freeDelivery
  references mention 100 AZN consistently" and dropped its `AnnouncementBar.message` assertion.
  The spec leaves `AnnouncementBar` untouched (§8), so restore that assertion as it was on `main`
  (`git show origin/main:artifacts/store/src/__tests__/i18n-consistency.test.ts`). Keep the rest of
  the rewrite only where the keys it checked no longer exist, and list the test by name in the notes.

## Notes

Append a "Fix round 1" section to `docs/audits/delivery-cost-notes.md`: per item what changed,
every test added, changed or restored by name, and the real output of `pnpm run typecheck`,
`pnpm test:unit` and `pnpm run audit:invariants`. You cannot run the integration tier — it needs
Supabase credentials and a running server. Say so; do not claim it passed. Run
`pnpm run docs:index` if you add a file under `docs/` or `prompts/`.

## Done means

The three local commands pass. Five commits. No `@ts-ignore`, no new `as any`, no `.skip()`, no
deleted or weakened test. Do not push.
