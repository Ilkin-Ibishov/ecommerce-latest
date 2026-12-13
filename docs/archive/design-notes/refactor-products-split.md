# Design note: split admin/products.ts

Status: approved by owner delegation (msg cmsg_01HMUSawSRP7rujJCMc5Q5tm5YGQnrEQfrWhH3osnCusoK). Behavior-preserving.

## Change
`routes/admin/products.ts` (710 lines) becomes a thin composer. Routes move to
`products-upload`, `products-list`, `products-create`, `products-bulk`, `products-write` (patch/delete),
`products-pricing` (price/stock), `products-duplicate` (kept last), plus `products-shared` (slug/SKU error mapper) and `products-router`
(one shared `Router`). Modules register on the shared router when imported; `products.ts` fixes the order (api-server `admin-routes.test.ts` pins the exact order)
(bulk before `/:id`).

## Trade-off
A shared singleton router, not `router.use(subRouters)`. Existing tests walk `productsRouter.stack` for flat
routes, so nested routers would break them; the singleton keeps the stack flat and the tests untouched.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: import order of side-effect modules is preserved by the bundler (esbuild keeps it).
- Not verified: `pnpm test:integration` (needs Supabase + API server; runs in CI).

Tests deleted, renamed or weakened: None.

Note: `products-list.ts` is ~225 lines (one list handler plus its row types and mapper); splitting it further would separate code that changes together.
