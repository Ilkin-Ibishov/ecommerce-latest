import { rel, isSql, isPostM1Migration } from './_shared.mjs';

export default {
  id: 'security-definer-service-role-privileges',
  why: 'Service-role SECURITY DEFINER functions have no auth.uid() context so must not contain auth.uid/is_admin guards, and must enforce explicit REVOKE/GRANT privileges.',
  run: (files) => {
    // Migrations from M1 on, in apply order: a later migration may fix an earlier grant.
    const migs = files
      .filter(({ file }) => isSql(file) && isPostM1Migration(rel(file)))
      .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

    const fnRe = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w.]+)\s*\(.*?\)\s*RETURNS\s+(\w+)(.*?)\$(\w*)\$(.*?)\$\4\$([^;]*);/gis;
    const grantRe = /\b(GRANT|REVOKE)\s+(?:EXECUTE|ALL(?:\s+PRIVILEGES)?)\s+ON\s+FUNCTION\s+([\w.]+)\s*\(.*?\)\s+(?:TO|FROM)\s+([^;]+);/gis;

    const definers = new Map(); // name -> file of last definition
    // Supabase's default privileges grant EXECUTE on new public functions to anon and
    // authenticated directly, so REVOKE ... FROM public alone removes nothing.
    const roles = new Map(); // name -> Set of roles holding EXECUTE
    const hits = [];

    for (const { file, text } of migs) {
      const r = rel(file);
      // A fresh database builds from the baseline onwards, never running archived migrations.
      // Clear definers and roles when reaching the baseline so prior archived REVOKEs do not
      // mask open privileges on functions recreated by the baseline.
      if (r === 'supabase/migrations/20261130061537_remote_schema.sql') {
        definers.clear();
        roles.clear();
      }
      // Statements in file order, so a REVOKE after a CREATE in the same file applies.
      const events = [];
      for (const m of text.matchAll(fnRe)) events.push({ at: m.index, fn: m });
      for (const m of text.matchAll(grantRe)) events.push({ at: m.index, grant: m });
      events.sort((a, b) => a.at - b.at);

      for (const e of events) {
        if (e.fn) {
          const [, qname, returns, pre, , body, post] = e.fn;
          const name = qname.split('.').pop();
          // RLS policies call is_admin() as the signed-in caller, so it needs auth.uid() and client
          // EXECUTE. Its original migration predates this check; the baseline brings it into scope.
          // Exempt only the known public.is_admin() signature and body, not any function with that name.
          if (
            /^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_admin\s*\(\s*\)\s*RETURNS\s+boolean\b/i.test(e.fn[0]) &&
            body.toLowerCase().trim().replace(/\s+/g, ' ') ===
              "select exists ( select 1 from public.users where id = auth.uid() and role = 'admin' )"
          ) {
            continue;
          }
          // T2 RLS helpers: policies call them as the signed-in caller, like is_admin(). Exempt only the
          // exact public signature and body (multi-tenancy-t2 design note §3).
          const norm = body.toLowerCase().trim().replace(/\s+/g, ' ');
          if (/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_store_admin\s*\(\s*p_store_id\s+uuid\s*\)/i.test(e.fn[0]) &&
            norm === "select exists ( select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.store_id = p_store_id )") continue;
          if (/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.current_store_id\s*\(\s*\)/i.test(e.fn[0]) &&
            norm.startsWith("select case r.role when 'store_api' then public.jwt_store_id()") &&
            norm.includes("(select u.store_id from public.users u where u.id = auth.uid())")) continue;
          // #537 RBAC: RLS policies call has_my_permission(text) as the signed-in caller (rbac-v1.md §7); it can only
          // ask about auth.uid(). Exempt only the exact public signature and body.
          if (/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.has_my_permission\s*\(\s*p_permission\s+text\s*\)/i.test(e.fn[0]) &&
            norm === "select public.has_permission((select auth.uid()), p_permission)") continue;
          // private.public_variant_availability() backs the security_invoker view
          // product_variant_public_availability. Anon must execute it; it returns only
          // variant_id, product_id and available_quantity. Exempt that exact name and schema.
          if (/^private\.public_variant_availability$/i.test(qname)) continue;
          // Its per-product form behind public.product_variant_availability_for(uuid[]) (20261230100000): same three
          // columns and store filter, narrowed to the asked products.
          if (/^private\.public_variant_availability_for$/i.test(qname)) continue;
          // private.category_is_visible(uuid) backs the "Categories: public read" policy (S12a): a policy on
          // categories cannot read categories again (42P17), so the anon storefront needs EXECUTE. It returns
          // one boolean for one category id. Exempt that exact name and schema.
          if (/^private\.category_is_visible$/i.test(qname)) continue;
          // #566: private.order_hold_queue_rows() backs the security_invoker view order_hold_queue, which staff screens
          // read for the "orders left without stock" warning. It returns rows only to holders of stock.view,
          // counter.view or orders.view (or the server roles), in the caller's store, and never a customer, price or
          // order content. authenticated must execute it. Exempt that exact name and schema.
          if (/^private\.order_hold_queue_rows$/i.test(qname)) continue;
          if (!/SECURITY\s+DEFINER/i.test(pre + post) || /^trigger$/i.test(returns)) continue;
          definers.set(name, r);
          if (!roles.has(name)) roles.set(name, new Set(['public', 'anon', 'authenticated']));
          if (/\b(auth\.uid\(\)|is_admin\(\))/i.test(body)) {
            hits.push({ file: r, line: 0, text: `SECURITY DEFINER function "${name}" contains auth.uid() or is_admin() which fails when called via service role client` });
          }
        } else {
          const [, verb, qname, list] = e.grant;
          const set = roles.get(qname.split('.').pop());
          if (!set) continue;
          for (const role of list.split(',').map((s) => s.trim().toLowerCase())) {
            verb.toUpperCase() === 'GRANT' ? set.add(role) : set.delete(role);
          }
        }
      }
    }

    for (const [name, file] of definers) {
      const set = roles.get(name);
      const open = ['public', 'anon', 'authenticated'].filter((role) => set.has(role));
      if (open.length || !set.has('service_role')) {
        hits.push({
          file,
          line: 0,
          text: `SECURITY DEFINER function "${name}" ends with EXECUTE for ${open.join(', ') || 'no client role'}${set.has('service_role') ? '' : ', missing service_role'}; revoke FROM public, anon, authenticated and grant TO service_role`,
        });
      }
    }
    return hits;
  },
};
