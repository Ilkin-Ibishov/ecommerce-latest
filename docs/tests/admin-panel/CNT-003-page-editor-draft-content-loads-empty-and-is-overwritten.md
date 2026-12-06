# CNT-003: Page editor opens drafts with empty content; Save then wipes the stored content

Status: fixed
Severity: high
Type: bug
Area: Pages / Page editor
Files: artifacts/store/src/pages/admin/PageEditorPage.tsx:119, artifacts/store/src/pages/admin/PageEditorPage.tsx:139-167, artifacts/store/src/pages/admin/PageEditorPage.tsx:276, artifacts/store/src/pages/admin/PageEditorPage.tsx:294-304, artifacts/api-server/src/routes/pages.ts:91-96, artifacts/api-server/src/routes/pages.ts:157

## Problem
The editor loads each translation's content from the **public** endpoint `GET /pages/:slug`. That
endpoint returns only published pages. For an unpublished page the request 404s, the `catch` fills the
translation with `content: ""`, and the editor opens blank. Saving that locale then PUTs the empty
content over the real one. Every page created in the editor starts unpublished (`published: false`),
so this happens to every new page until someone publishes it.

## Evidence
```ts
// PageEditorPage.tsx:144-146
const fullPage = await adminJson(apiUrl(`/pages/${found.slug}?locale=${locale}`));
// PageEditorPage.tsx:156-164 (catch)
translationMap[locale] = { locale, title: t.title ?? "", content: "", meta_title: "", meta_description: "" };
// pages.ts:94-95
.eq("slug", slug)
.eq("published", true)
```
The admin list endpoint (`pages.ts:157`) selects only `page_translations(id, locale, title)`, so no
admin route returns content. The editor also downloads every page (`PageEditorPage.tsx:119`) just to
find one by id.

## Impact
The shop owner writes a page, saves it as a draft, reopens it, and sees an empty editor. If they save
(for example to fix a typo in the title), the draft body is gone for good. Meta title and description
are reset the same way.

## Fix
Add an admin read for one page with its full translations (e.g. `GET /admin/pages/:id`, selecting
`page_translations(id, locale, title, content, meta_title, meta_description)` behind `requireAdmin`).
Load the editor from it in `loadPage`, and drop the public-endpoint loop and the fetch of every page.
On a load failure, show an error and block Save rather than substituting empty content.

## Acceptance
- An unpublished page with content opens in the editor showing that content in every locale.
- Saving an unchanged draft leaves `page_translations.content` unchanged.
- The editor makes one request to load a page.

## Resolution
- **Commit:** `45530cb`
- **Changes:**
  - `artifacts/api-server/src/routes/pages.ts`: added `GET /admin/pages/:id` behind `requireAdmin`, returning the single page (draft or published) with full `page_translations(id, locale, title, content, meta_title, meta_description)`.
  - `artifacts/store/src/pages/admin/PageEditorPage.tsx`: replaced the full-list + per-locale public `/pages/:slug` fetch loop with a single `GET /admin/pages/${pageId}` call, hydrated TipTap content cleanly once loaded, and blocked Save on load failures by rendering an error state with retry/back actions instead of empty fields.
- **Tests:** `artifacts/store/src/__tests__/cnt-003-admin-pages-route.test.ts` (5 tests) and `artifacts/store/src/__tests__/cnt-003-page-editor-load.test.ts` (3 tests).
