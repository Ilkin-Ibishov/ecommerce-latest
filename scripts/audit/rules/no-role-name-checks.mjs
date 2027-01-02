import { rel, isCode, isSql, blankComments, blankImports } from './_shared.mjs';

/**
 * #543 RBAC lint (docs/design-notes/roles-and-permissions.md, spec §9.1, S44). Since F2–F4 every team check is a
 * permission: the route registry (lib/route-permissions.ts) and require_permission / has_permission in SQL. A new
 * check on a role NAME would silently bypass a store's custom roles, so new code may not add one:
 *   1. API routes: `userRole ===` / `!==` (or `==` / `!=`, either side) in artifacts/api-server/src/routes/**.
 *   2. New migrations (from MIGRATIONS_FROM on): `<x>role = 'admin'|'staff'`, `<x>role <> …`, `<x>role IN (…'staff'…)`
 *      or `ARRAY[…'admin'…]`, unless the statement is inside the body of an allowlisted function.
 *   isOwner(req) in a route counts as an owner check (#891), and so does any other reference to isOwner: an alias
 *   (`import { isOwner as owner }`) or a bare name (`const f = isOwner`) would hide the call from the check (#910).
 *   In src/lib and src/middlewares (all but requireTeam.ts, which defines it) any isOwner use counts too (#918).
 * The allowlist is closed. Adding to it is a review decision: give the reason next to the name.
 */

// The first migration after phase F3 (#539). F1–F3 were mapped function by function against the spec's Appendix B;
// the lint covers every migration from F4 (#540) on.
export const MIGRATIONS_FROM = '20261221120000';

// Inline owner-only checks a route may keep. Only a comparison with "admin" (the owner) passes, and only here.
export const ROUTE_OWNER_CHECKS = new Map([
  ['artifacts/api-server/src/routes/admin/inbox.ts', 'S42: the events feed and the owner-level keys are owner-only'],
  ['artifacts/api-server/src/routes/admin/today.ts', 'the onboarding section is owner-only, as GET /admin/onboarding (docs/archive/design-notes/admin-today-one-request.md)'],
]);

// Functions whose body may name a user role (spec §3.3 group 2 and 3, Appendix B rows marked "keep").
export const SQL_ALLOWLIST = new Map([
  // Eligibility: what a person IS (carrier, assignee, person in a cash movement), not what they may do.
  ['assign_order_carrier', 'eligibility: who can carry an order'],
  ['earn_require_seller', 'eligibility: a seller is staff or the owner'],
  ['change_order_carrier', 'eligibility: who can carry a delivered order'],
  ['assign_order_courier', 'eligibility: the target must be a courier'],
  ['guard_order_courier', 'eligibility trigger'],
  ['guard_pickup_payment', 'eligibility: the owner as carrier'],
  ['courier_cash_debts', 'eligibility: who owes courier cash'],
  ['close_cash_box', 'eligibility of p_taken_by'],
  ['plan_assembly_batch', 'eligibility of the assignee'],
  ['reassign_courier_orders', 'eligibility of the target carrier'],
  ['record_delivery_attempt', 'the courier branch'],
  ['set_self_delivered', 'the owner-as-carrier rule'],
  ['change_order_address', 'history label owner/staff (what the actor is)'],
  ['set_order_status', 'history label owner/staff (what the actor is)'],
  // System and infrastructure.
  ['ensure_an_admin_remains', 'system: one owner per store'],
  ['handle_new_user', 'system: sign-up'],
  ['self_delivery_enabled', 'system: store has no courier'],
  ['trg_enforce_staff_plan_limit', 'system: seat count'],
  ['trg_users_courier_left', 'system: courier or seller leaving'],
  ['set_user_role', 'the only role writer; owner protections'],
  ['ensure_default_store_role', 'RBAC core: a seller always has a store role (S32)'],
  ['get_team_access', 'RBAC core: who is a team member'],
  ['trg_users_store_role_sync', 'RBAC core: the default-role trigger (S32)'],
  ['rbac_member_permissions', 'RBAC core: owner = every key, seller = store role keys'],
  ['rbac_assert_team_change', 'RBAC core: the subset rule and owner protections (§11)'],
  ['assign_store_role', 'RBAC core: only a seller has a store role'],
  ['change_team_member', 'RBAC core: role changes and the subset rule (§11)'],
  // Owner-only checks (§4.4).
  ['is_admin', 'owner check used by owner-only policies'],
  ['is_store_admin', 'owner check'],
  ['rbac_require_owner', 'owner-only RPC guard (RB002)'],
  ['has_permission', 'the owner holds every key'],
  ['set_bank_commission', 'owner-only setting (§4.4)'],
]);

const ROLE = String.raw`'(?:admin|staff)'`;
const SQL_PATTERNS = [
  new RegExp(String.raw`\w*role\s*(?:=|<>|!=)\s*${ROLE}`, 'i'),
  new RegExp(String.raw`${ROLE}\s*(?:=|<>|!=)\s*\w*role\b`, 'i'),
  new RegExp(String.raw`\w*role\s+(?:not\s+)?in\s*\([^)]*${ROLE}`, 'i'),
  new RegExp(String.raw`\barray\s*\[[^\]]*${ROLE}`, 'i'),
];
const ROUTE_PATTERN = /\buserRole\s*[!=]==?|[!=]==?\s*(?:\w+\.)*userRole\b/;
const ROUTE_OWNER_ONLY = /\buserRole\s*[!=]==?\s*["'`]admin["'`]|["'`]admin["'`]\s*[!=]==?\s*(?:\w+\.)*userRole\b/;
// #891: isOwner(req) (middlewares/requireTeam.ts) is the same owner check by name, so it is held to the same allowlist.
const ROUTE_IS_OWNER = /\bisOwner\s*(?:\?\.)?\(/;
// #910: a bare reference hides the call under another name (`const f = isOwner`, a callback). A field of that name
// (`row.isOwner`, `{ isOwner: true }`) or a word in a string is not one.
const ROUTE_IS_OWNER_BARE = /(?<![.\w'"`])\bisOwner\b(?!\s*(?:\?\.)?\(|\s*\??:|['"`])/;
// An alias, quoted (`"isOwner" as o`) or split over lines.
const ROUTE_IS_OWNER_ALIAS = /["']?\bisOwner["']?\s+as\b/g;

// Blank `--` comments (outside single-quoted strings), keeping every newline so line numbers stay.
function stripLineComments(sql) {
  let out = '';
  let inString = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) {
      out += ch;
      if (ch === "'") inString = false;
    } else if (ch === "'") {
      inString = true;
      out += ch;
    } else if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') { out += ' '; i++; }
      if (i < sql.length) out += '\n';
    } else {
      out += ch;
    }
  }
  return out;
}

// [start, end, name] of every function body ($tag$ … $tag$) in the file.
function functionBodies(sql) {
  const bodies = [];
  const head = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w."]+)\s*\(/gi;
  let m;
  while ((m = head.exec(sql)) !== null) {
    const name = m[1].replace(/"/g, '').split('.').pop().toLowerCase();
    const open = /\$(\w*)\$/g;
    open.lastIndex = head.lastIndex;
    const o = open.exec(sql);
    if (!o) continue;
    const close = sql.indexOf(o[0], open.lastIndex);
    const end = close === -1 ? sql.length : close + o[0].length;
    bodies.push([o.index, end, name]);
    head.lastIndex = end;
  }
  return bodies;
}

// #918: a wrapper (`export const ownerOnly = (req) => isOwner(req)`) in lib/ or middlewares/ would let a route make the
// owner check without naming isOwner, so those folders are held to the isOwner part of the check too. Only the file that
// defines isOwner may use it there. Role names are not checked there: the route rule above is about routes.
const OWNER_HOME = 'artifacts/api-server/src/middlewares/requireTeam.ts';
const scansIsOwnerOnly = (r) => /^artifacts\/api-server\/src\/(?:lib|middlewares)\//.test(r) && r !== OWNER_HOME;

function routeHits(r, text, { isOwnerOnly = false } = {}) {
  const hits = [];
  const raw = text.split('\n');
  const noComments = blankComments(text);
  // An import names isOwner without calling it, so only its alias counts there.
  const code = blankImports(noComments).split('\n');
  const lineOf = (at) => noComments.slice(0, at).split('\n').length - 1;
  const aliasLines = new Set([...noComments.matchAll(ROUTE_IS_OWNER_ALIAS)].map((m) => lineOf(m.index)));
  code.forEach((line, i) => {
    const alias = aliasLines.has(i) || ROUTE_IS_OWNER_BARE.test(line);
    if (isOwnerOnly) {
      if (alias || ROUTE_IS_OWNER.test(line)) hits.push({ file: r, line: i + 1, text: raw[i].trim().slice(0, 140) });
      return;
    }
    const named = ROUTE_PATTERN.test(line);
    if (!alias && !named && !ROUTE_IS_OWNER.test(line)) return;
    if (!alias && ROUTE_OWNER_CHECKS.has(r) && (!named || ROUTE_OWNER_ONLY.test(line)) && !/["'`](?:staff|courier|customer)["'`]/.test(line)) return;
    hits.push({ file: r, line: i + 1, text: raw[i].trim().slice(0, 140) });
  });
  return hits;
}

function migrationHits(r, text) {
  const sql = stripLineComments(text);
  const bodies = functionBodies(sql);
  const lineStarts = [0];
  for (let i = 0; i < sql.length; i++) if (sql[i] === '\n') lineStarts.push(i + 1);
  const hits = [];
  sql.split('\n').forEach((line, i) => {
    if (!SQL_PATTERNS.some((p) => p.test(line))) return;
    const at = lineStarts[i];
    const fn = bodies.find(([s, e]) => at >= s && at < e)?.[2];
    if (fn && SQL_ALLOWLIST.has(fn)) return;
    hits.push({ file: r, line: i + 1, text: `${fn ? fn + ': ' : ''}${line.trim()}`.slice(0, 140) });
  });
  return hits;
}

export default {
  id: 'no-role-name-checks',
  why: 'RBAC (spec §9.1, S44): team access is decided by permission keys (guard() / can() in the API, require_permission / has_permission in SQL), so a new check on a role name would bypass custom store roles. Allowed: owner-only checks listed in ROUTE_OWNER_CHECKS (isOwner outside routes only in middlewares/requireTeam.ts, #918), and in migrations the eligibility, system and owner-only functions of SQL_ALLOWLIST (Appendix B "keep").',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      const r = rel(file);
      const isTest = /\.test\.|__tests__/.test(r);
      if (isCode(file) && r.startsWith('artifacts/api-server/src/routes/') && !isTest) {
        hits.push(...routeHits(r, text));
      } else if (isCode(file) && scansIsOwnerOnly(r) && !isTest) {
        hits.push(...routeHits(r, text, { isOwnerOnly: true }));
      } else if (isSql(file)) {
        const ts = /^supabase\/migrations\/(\d{14})_/.exec(r)?.[1];
        if (ts && ts >= MIGRATIONS_FROM) hits.push(...migrationHits(r, text));
      }
    }
    return hits;
  },
};
