---
name: openapi-codegen
description: Regenerates the API TypeScript types and Zod schemas with Orval from lib/api-spec/openapi.yaml. Use when changing the OpenAPI spec or a backend endpoint contract.
---

# OpenAPI Codegen Workflow

This project uses OpenAPI as the single source of truth for the API contract between `artifacts/api-server` and `artifacts/store`. Code generation is handled via Orval.

## When to Run

1. You added, modified, or deleted an API route in `artifacts/api-server`.
2. You modified an OpenAPI spec in `lib/api-spec/` or schema definitions.
3. You need regenerated TypeScript types or Zod validation schemas for API requests/responses.

## How to Execute

Run the codegen command from the repository root:

```bash
pnpm --filter @workspace/api-spec run codegen
```

## Generated Outputs

The codegen command updates files in:
- `lib/api-client-react/src/generated/api.schemas.ts` — TypeScript types only (schemas-only since #746; the
  hooks file is deleted after generation). The store calls the API through `lib/api-client.ts`.
- `lib/api-zod/` — Zod schemas used by `artifacts/api-server` for request validation

## Verification Steps

After running codegen, always verify type safety and invariants:

1. **Check generated diff**:
   ```bash
   git status --short lib/
   ```
2. **Run TypeScript check**:
   ```bash
   pnpm run typecheck
   ```
3. If there are type errors in either `artifacts/store` or `artifacts/api-server`, adjust the route handlers or components to match the updated contract.
