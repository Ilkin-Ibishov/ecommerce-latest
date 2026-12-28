# Cases to cover (M and L)

Write the acceptance criteria from this list, not from the happy path. For each row, either write a criterion or
say in one line why it does not apply. Names of roles, keys and settings come from their defining files
(`docs/design-notes/roles-and-permissions.md`, `lib/common/src/permissions.ts`); never invent one.

## Journeys first
One line per journey: **persona wants goal: step → step → result**, then its failure branch (what they see when a step
fails and how they recover). Cover every persona the change touches: shop owner, each staff role that can reach the
screen, courier, customer (before and after signing in), platform admin.

## Who
- Each role that **may** do it does it; each role that **may not** is refused by the API, not only hidden in the UI.
- The owner is never locked out. A permission key given to a store role works; taking it away stops it.
- Another store's user, or a signed-in shopper, cannot read or change it (tenant isolation, RLS).

## Which shop
- Per-shop settings both on and off, and the default a new shop gets.
- Plan and trial: a feature limited to a higher plan (e.g. own domain needs Pro), a paused store, an expired trial
  (`docs/rules/07-plans-and-trial.md`).
- A shop with its own domain and one on a `satio.website` subdomain, when hosts matter.

## What data
- Empty, one, many (a shop has hundreds of SKUs: lists page, nothing fetched unbounded).
- Products with and without variants; hidden, archived or deleted items; gift options.
- Zero, negative, very large and decimal amounts; whole units only for stock; qəpik rounding.
- Out of stock, reserved stock, a sale with no stock pending approval (`docs/rules/03-stock.md`).

## When and how often
- Two requests at once and a double tap: only one may pass a check.
- Failure halfway: nothing is half written; the user sees a clear error and can retry.
- Baku time: day boundaries, closed days, codes and links that expire.
- Undo path: cancel, return, correction. Every change leaves its audit log and ledger rows.

## Money
- The sale, payments, till, refunds and courier cash agree to the qəpik (`docs/rules/06-money.md`).
- Cash vs card vs installment; discount limits; a debt over the limit.

## Messages
- A WhatsApp message goes once, on the right event, in the customer's language, with the shop's name.
- Nothing goes to a customer when the shop turned that message off.

## Screens
- `az`, `ru` and `en` (Russian runs longest); no server text shown to a user.
- 360 px phone and desktop; loading, empty, error and success states; the error is in view.
- Keyboard and screen reader names; the main design canvas updated (owner rule, Dec 24).

## After
- Reports, dashboards and exports show the change correctly.
- The change is in `docs/rules/` or `docs/decisions.md` when it adds or changes a rule.
