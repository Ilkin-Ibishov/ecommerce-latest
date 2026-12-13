# Design note: split admin stocktakes and receipts routes

Status: approved by owner delegation (msg cmsg_01HMUSawSRP7rujJCMc5Q5tm5YGQnrEQfrWhH3osnCusoK). Behavior-preserving.

## Change
Same pattern as `products-*` (see refactor-products-split.md): `<name>-shared.ts` holds the shared `Router`, types, Zod schemas and
helpers; route modules register on it when imported; `<name>.ts` imports them in the original order.
- stocktakes (634 lines): `-crud` (list, create, get), `-update` (patch, delete), `-resolve` (variance, resolve), `-post` (opening-costs, post).
- receipts (592 lines): `-list` (list, create), `-detail` (get), `-update` (patch, delete), `-post` (post, reverse).
Handler bodies are moved byte for byte; no RPC, ledger or money logic is edited.
Route order checked against `admin-routes.test.ts` expectations (same order).

## Test path change
`stocktake-mutation-guards.test.ts` static inspection read `routes/admin/stocktakes.ts` for the `DELETE /admin/stocktakes/:id` guard; it now reads
`stocktakes-update.ts`, where that route lives. Same assertion, only the file path changed.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: none beyond the above.
- Not verified: `pnpm test:integration` (CI).

Tests deleted or weakened: None. Modified: the path above.
