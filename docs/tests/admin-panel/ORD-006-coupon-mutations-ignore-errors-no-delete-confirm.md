# ORD-006: Coupon save/toggle/delete ignore server errors; deleting a used coupon fails silently and has no confirmation

Status: fixed
Severity: medium
Type: bug
Area: Coupons / CouponsPage + admin coupons API
Files: artifacts/store/src/pages/admin/CouponsPage.tsx:24-28, artifacts/store/src/pages/admin/CouponsPage.tsx:37-60, artifacts/store/src/pages/admin/CouponsPage.tsx:139, artifacts/api-server/src/routes/admin/coupons.ts:40-51, supabase/migrations/20261130061537_remote_schema.sql:3409

## Problem
The API's PATCH and DELETE handlers discard the Supabase `{ error }` and always answer `{ success: true }`. The page updates local state optimistically without checking `res.ok`. `orders.coupon_id` references `coupons(id)` without `ON DELETE`, so deleting any coupon that was ever used fails in the database, yet the row vanishes from the list and reappears on reload. Create errors (duplicate code, `discount_value > 0` check) close the form with no message. Delete runs on a single click with no confirmation. The initial load has no error or loading state, so a failed fetch shows "no coupons".

## Evidence
- `coupons.ts:40-46` `await (ctx.admin as any).from("coupons").update({...}).eq("id", req.params.id); return res.json({ success: true });` and `:51-52` same for `.delete()`.
- `remote_schema.sql:3409` `ADD CONSTRAINT "orders_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES public.coupons(id);`
- `CouponsPage.tsx:42-43`, `:53-54`, `:58-59` mutate state without reading the response; `:45-49` closes the form when `data.id` is absent.
- `CouponsPage.tsx:139` `<button onClick={() => handleDelete(c.id)}>` — no `useConfirm()` (required by artifacts/store/AGENTS.md).
- `CouponsPage.tsx:24-28` no `.catch`, no loading flag; `:119-120` renders the empty state while loading.

## Impact
Owner believes a coupon is deleted or deactivated while it is still live at checkout; mistakes are one click away and invisible.

## Fix
Return the DB error from PATCH/DELETE (`409` on FK violation with a message suggesting deactivation). In `CouponsPage.tsx` check `res.ok`, show the error, update state only on success, add `useConfirm()` + `<ConfirmDialog>` for delete, and add loading/error states.

## Acceptance
- Deleting a coupon referenced by an order shows an error and the coupon stays in the list.
- Creating a duplicate code shows an error and keeps the form open.
- Delete asks for confirmation.

## Resolution
- `artifacts/api-server/src/routes/admin/coupons.ts`: `DELETE /admin/coupons/:id` passes `{ fkMessage: "Cannot delete a coupon that has been used in orders. Deactivate it instead." }` to `sendDbError` so FK violations return 409 with a clear deactivation message.
- `artifacts/store/src/pages/admin/CouponsPage.tsx`: Added `useConfirm()` + `<ConfirmDialog>` confirmation before deleting, `loading` and `deletingId` states, `!data.id` guard on POST, and visible error handling keeping rows intact on server errors.
- Verified with unit tests in `artifacts/store/src/__tests__/ord-wave2b-medium.test.ts` and `ord-coupons-page.test.ts`.
