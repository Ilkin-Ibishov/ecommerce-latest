# CNT-006: Banner form text fields lose focus after every typed character

Status: fixed
Severity: high
Type: bug
Area: Banners (`/admin/banners`)
Files: artifacts/store/src/pages/admin/BannersPage.tsx:121-127, artifacts/store/src/pages/admin/BannersPage.tsx:226-230

## Problem
The field component `F` is declared inside `BannersPage`'s render body. Every keystroke updates
`form`, the page re-renders, and `F` becomes a new component type. React then unmounts and remounts
the `<input>`, so the caret leaves the field after each character. Title, subtitle, CTA text and CTA
URL are all built with `F`.

## Evidence
```tsx
// BannersPage.tsx:121
const F = ({ label, value, onChange, placeholder }: {...}) => (
  <div> <label ...>{label}</label> <input type="text" value={value} onChange={(e) => onChange(e.target.value)} ... /> </div>
);
// BannersPage.tsx:226
<F label={t("Admin.Banners.labelTitle")} value={form.title} onChange={(v) => setForm((f) => ({ ...f, title: v }))} ... />
```

## Impact
Typing a banner title means clicking back into the field after every letter, which makes the form
close to unusable. Mobile IMEs and screen readers are hit hardest.

## Fix
Move `F` to module scope (next to the imports), or inline the four inputs. No behaviour change
beyond that.

## Acceptance
- Typing "Summer sale" into the banner title field in one go keeps focus and produces the full string.
- A component test renders the modal, types several characters, and asserts the input is still `document.activeElement`.

## Resolution
- **Commit:** `9a65e54`
- **Changes:** Hoisted the inline `F` input helper in `artifacts/store/src/pages/admin/BannersPage.tsx` to module scope as `BannerTextField` (with `useId()` `<label htmlFor>` association and `name` attributes) so React preserves component identity and DOM focus across keystrokes. Also moved `setSaving(false)` into `finally` in `handleSave`.
- **Tests:** `artifacts/store/src/__tests__/cnt-006-banner-form-focus.test.ts` (2 tests verifying DOM node stability and `document.activeElement` retention across every keystroke in Title, Subtitle, CTA text, and CTA URL).
