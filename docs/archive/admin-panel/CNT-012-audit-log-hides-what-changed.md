# CNT-012: Audit log never shows what changed; actions are shown as raw codes

Status: fixed
Severity: medium
Type: business
Area: Audit log (`/admin/audit`)
Files: artifacts/store/src/pages/admin/AuditPage.tsx:59-95, artifacts/store/src/pages/admin/AuditPage.tsx:10-15, artifacts/api-server/src/lib/audit.ts:53-61, supabase/migrations/20261130061537_remote_schema.sql:2897-2903

## Problem
Every audit row stores a `changes` JSONB (old/new role, settings diff, banner payload, moderated
comment state). The page selects it (`select("*, users(full_name)")`) but renders only time, actor,
raw action code, and `entity · first 8 chars of entity_id`. There is no detail view, and the entity is
not linked to the record it names. Action names are shown untranslated (`change_user_role`,
`update_settings`). Only four of them get a colour, and those four do not include role or settings
changes.

## Evidence
```tsx
// AuditPage.tsx:79-81 — action rendered verbatim
<span className={ACTION_COLORS[log.action] ?? "text-muted-foreground"}>{log.action}</span>
// AuditPage.tsx:88-93 — entity + truncated id, no changes column
```
`set_user_role` writes `jsonb_build_object('old_role', v_old_role, 'new_role', p_role)`
(remote_schema.sql:2897-2903), and none of it is visible.

## Impact
The owner cannot answer "who changed what": for example, which role a staff member got, or what the
delivery fee was before a settings change. That is the purpose of an audit log.

## Fix
Add an expandable row (native `<details>`) that renders `changes` as key: value pairs. Translate
action codes through `t("Admin.Audit.action.<code>")` with the raw code as fallback. Link `entity_id`
to the admin page for known entities (`user`, `pages`, `banner`).

## Acceptance
- Expanding a `change_user_role` row shows the old and new role.
- Action labels come from the i18n dictionaries in all three locales.

## Resolution
Closed 2026-12-06 in Round C. Added `audit-action-labels.ts` and localized labels (`Admin.Audit.actions.*`) in `en.ts`, `az.ts`, and `ru.ts` covering all emitted API and SQL audit actions (including `change_user_role` and `set_delivery_fee`), linked `entity` / `entity_id` to their admin pages, and added a native expandable `<details>` column in `AuditPage.tsx` displaying `changes` key/value pairs. Verified in `artifacts/store/src/__tests__/cnt-012-014-021.test.ts`.
