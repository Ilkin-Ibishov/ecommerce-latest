#!/usr/bin/env node
/**
 * Checks that a PR declares its tier (S, M or L, skill `dev-cycle`), that the tier is not below the minimum its
 * changed paths call for, and that the gates of that tier are ticked. Dependency-free so it runs before install.
 *
 * Input, one of:
 *   CI:     env PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN, PR_BODY, PR_DRAFT, PR_USER_TYPE (files from the REST API)
 *   local:  --body-file <file> [--base <ref>]            (files from `git diff --numstat <ref>...HEAD`)
 *   tests:  --body-file <file> --files-file <file>       (lines "added<TAB>deleted<TAB>path", like --numstat)
 * Options: --draft (only the tier line is checked). Exit 1 with one line per problem.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const RANK = { S: 0, M: 1, L: 2 };
const CODE = /^(artifacts|lib|supabase|scripts)\//;
const NOT_COUNTED = /(^|\/)tests?\/|\.test\.|\.spec\.|^lib\/api-(zod|client|spec)|schema\.snapshot\.txt$|\.md$|pnpm-lock\.yaml$/;
const RISK = /stock|inventor|counter|till|money|payment|refund|courier|cost|price|order|auth|permission|role|rls|billing|plan|whatsapp|messag/i;
const LAYERS = [
  ['store', /^artifacts\/store\//],
  ['API', /^(artifacts\/api-server|lib)\//],
  ['database', /^supabase\/migrations\//],
];

/** files: [{ path, added, deleted }] → { tier, reasons } */
export function minimumTier(files) {
  const reasons = { M: [], L: [] };
  const counted = files.filter((f) => CODE.test(f.path) && !NOT_COUNTED.test(f.path));
  if (files.some((f) => f.path.startsWith('supabase/migrations/'))) reasons.M.push('a migration');
  if (files.some((f) => f.path.startsWith('docs/rules/'))) reasons.M.push('a business rule file');
  const risky = counted.find((f) => RISK.test(f.path));
  if (risky) reasons.M.push(`stock, money, order or auth code (${risky.path})`);
  const layers = LAYERS.filter(([, re]) => counted.some((f) => re.test(f.path))).map(([name]) => name);
  if (layers.length === 3) reasons.L.push('store, API and database all change');
  else if (layers.length === 2) reasons.M.push(`two layers change (${layers.join(', ')})`);
  const lines = counted.reduce((n, f) => n + f.added + f.deleted, 0);
  if (lines > 300) reasons.M.push(`${lines} changed lines outside tests and generated files`);
  const tier = reasons.L.length ? 'L' : reasons.M.length ? 'M' : 'S';
  return { tier, reasons: reasons[tier] ?? [] };
}

/** → array of problems; empty means the PR passes. */
export function checkPr({ body, files, draft = false }) {
  const text = (body ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const declared = text.match(/^\s*Tier:\s*\**\s*([SML])\b/im)?.[1]?.toUpperCase();
  if (!declared) return ['No "Tier: S", "Tier: M" or "Tier: L" line in the PR description (skill dev-cycle).'];
  const problems = [];
  const floor = minimumTier(files);
  const override = text.match(/^\s*Tier override:\s*(\S.*)$/im);
  if (RANK[declared] < RANK[floor.tier] && !override) {
    problems.push(`Tier ${declared} is below the minimum ${floor.tier} for this diff (${floor.reasons.join('; ')}). ` +
      'Raise the tier, or add "Tier override: <why>".');
  }
  if (draft) return problems;
  const needed = ['S', 'M', 'L'].filter((t) => RANK[t] <= RANK[declared]);
  for (const t of needed) {
    const section = gateSection(text, t);
    if (section === null) { problems.push(`Gates for ${t} are missing: keep the template's "### ${t}" list.`); continue; }
    for (const line of section) {
      if (/^\s*[-*]\s+\[ \]/.test(line) && !/N\/A/.test(line)) problems.push(`Unticked ${t} gate: ${line.trim()}`);
    }
  }
  return problems;
}

function gateSection(text, tier) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^###\\s+${tier}\\b`).test(l));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{2,3}\s/.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

const parseNumstat = (out) => out.split('\n').filter(Boolean).map((l) => {
  const [a, d, ...p] = l.split('\t');
  return { path: p.join('\t'), added: Number(a) || 0, deleted: Number(d) || 0 };
});

async function filesFromApi() {
  const files = [];
  for (let page = 1; page <= 30; page++) {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/pulls/${process.env.PR_NUMBER}/files?per_page=100&page=${page}`, {
      headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status} listing PR files`);
    const batch = await res.json();
    files.push(...batch.map((f) => ({ path: f.filename, added: f.additions, deleted: f.deletions })));
    if (batch.length < 100) break;
  }
  return files;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  if (process.env.PR_USER_TYPE === 'Bot') { console.log('pr tier: skipped for a bot PR'); return; }
  const body = opt('--body-file') ? readFileSync(opt('--body-file'), 'utf8') : process.env.PR_BODY;
  let files;
  if (opt('--files-file')) files = parseNumstat(readFileSync(opt('--files-file'), 'utf8'));
  else if (process.env.PR_NUMBER) files = await filesFromApi();
  else files = parseNumstat(execFileSync('git', ['diff', '--numstat', `${opt('--base') ?? 'origin/main'}...HEAD`], { encoding: 'utf8' }));
  const draft = args.includes('--draft') || process.env.PR_DRAFT === 'true';
  const problems = checkPr({ body, files, draft });
  if (problems.length) { console.error('pr tier check failed (skill dev-cycle):\n' + problems.join('\n')); process.exit(1); }
  console.log(`pr tier ok (minimum for this diff: ${minimumTier(files).tier}${draft ? ', draft: gates not checked' : ''})`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('check-pr-tier.mjs')) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
