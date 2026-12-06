# CNT-016: Creating a page: slug auto-generation mangles AZ/RU titles, and a failed save cannot be retried

Status: fixed
Severity: medium
Type: bug
Area: Page editor (`/admin/pages/new/edit`)
Files: artifacts/store/src/pages/admin/PageEditorPage.tsx:73, artifacts/store/src/pages/admin/PageEditorPage.tsx:76-84, artifacts/store/src/pages/admin/PageEditorPage.tsx:229-237, artifacts/store/src/pages/admin/PageEditorPage.tsx:269-282, artifacts/store/src/pages/admin/PageEditorPage.tsx:309-311, artifacts/api-server/src/routes/pages.ts:214-224

## Problem
1. `generateSlug` removes every character outside `[\w\s-]`. In JS, `\w` is ASCII-only, so
   Azerbaijani letters (ə, ş, ç, ğ, ı, ö, ü) and all Cyrillic are deleted. "Çatdırılma" becomes
   `atdrlma`, and a Russian title becomes an empty slug.
2. When the slug field is empty at save time, `handleSave` computes a slug into a local variable and
   calls `setSlug`, but the POST body later reads the **state** `slug.trim()`, which is still `""`.
   Validation passes, and the server then answers 400 "Slug is required".
3. Creation is two requests: POST the page, then PUT the translation. If the PUT fails, the page row
   exists, but `isNew` is still true (it is derived from the URL `pageId === "new"`, and navigation
   happens only on full success). Pressing Save again POSTs the same slug and gets 409 "Slug already in
   use". The user is stuck, and an orphan page without a translation remains.

## Evidence
```ts
// PageEditorPage.tsx:80
.replace(/[^\w\s-]/g, "")
// PageEditorPage.tsx:231-232 vs 270
trimmedSlug = generateSlug(currentTranslations.az.title); setSlug(trimmedSlug);
...
const trimmedSlug = slug.trim();   // stale state
// PageEditorPage.tsx:73
const isNew = pageId === "new";
```

## Impact
Owners of an Azerbaijani/Russian shop get unreadable URLs, or validation errors they cannot
understand. A transient error during creation leaves a broken page and blocks the form.

## Fix
Transliterate AZ/RU letters to Latin in `generateSlug` (a small map). Pass the locally computed slug
to the POST instead of reading state. After a successful POST, `navigate` to
`/admin/pages/${created.id}/edit` with `replace` **before** the translation PUT, or key `isNew` off
`page?.id`, so a retry PUTs to the existing page.

## Acceptance
- Title "Çatdırılma şərtləri" yields slug `catdirilma-sertleri`.
- Typing a title on the EN tab only and saving creates the page with the generated slug.
- If the translation PUT fails once, the next Save succeeds without a 409.

## Resolution
- Updated `artifacts/store/src/pages/admin/PageEditorPage.tsx`:
  - Exported `generateSlug` with an Azerbaijani (`ə→e, ş→s, ç→c, ğ→g, ö→o, ü→u, ı→i, İ→i`) and Russian Cyrillic transliteration map plus `NFKD` diacritic stripping.
  - Keyed `isNew` off `pageId === "new" && !page?.id` so once `POST /admin/pages` succeeds, any subsequent retry after a failed translation `PUT` uses `PATCH` + `PUT` on the created `page.id` instead of re-POSTing and triggering a 409.
  - Updated `initialTranslationsRef.current` per locale as each `PUT` succeeds and navigated with `{ replace: true }` once creation + translations succeed.
- Added unit tests in `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`.
