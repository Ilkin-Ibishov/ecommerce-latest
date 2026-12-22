#!/usr/bin/env bash
# Vercel "Ignored Build Step". Exit 0 = skip the deploy, exit 1 = build.
# Usage: bash scripts/vercel-ignore.sh store
# Only the legacy Vercel storefront project uses it (fallback, #599 retires it; the API left Vercel for Railway).
# Hobby plan allows 100 deploys/day. git.deploymentEnabled in vercel.json already stops every branch but main
# from creating a deployment; this script then skips main builds when no file this app needs changed.
# On any doubt (no git history, unknown app) it builds.
app="${1:-}"
[ "${VERCEL_GIT_COMMIT_REF:-main}" != "main" ] && { echo "skip: not main"; exit 0; }

shared=(package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json lib)
excl=(':!*.md' ':!*.test.*' ':!*.spec.*' ':!**/tests' ':!**/playwright')
case "$app" in
  store) paths=("${shared[@]}" vercel.json artifacts/store artifacts/supabase-types) ;;
  api) echo "skip: the API runs on Railway, not Vercel"; exit 0 ;;
  *) echo "build: unknown app '$app'"; exit 1 ;;
esac

if ! git rev-parse --verify -q HEAD^ >/dev/null; then echo "build: no parent commit"; exit 1; fi
if git diff --quiet HEAD^ HEAD -- "${paths[@]}" "${excl[@]}"; then
  echo "skip: no $app-relevant changes"; exit 0
fi
echo "build: $app-relevant changes"; exit 1
