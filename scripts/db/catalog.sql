-- Every schema object this project owns, one row each (kind, name, def), in a stable order.
-- Run it on two databases and compare: equal output means equal schema, grants included.
-- An empty search_path makes Postgres print fully qualified names on every server. CR is stripped,
-- because some live function bodies were created with CRLF. Column order is ignored.
-- Left out on purpose: rls_auto_enable (see docs/audits/reproducible-database-notes.md), objects
-- owned by extensions, comments, and everything the platform manages in auth and storage.
set search_path = '';

with
rels as (
  select c.* from pg_catalog.pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S')
    and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_class'::regclass
                    and d.objid = c.oid and d.deptype = 'e')
),
fns as (
  select p.*, p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')' as sig
  from pg_catalog.pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and p.proname <> 'rls_auto_enable'
    and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_proc'::regclass
                    and d.objid = p.oid and d.deptype = 'e')
),
acls as (
  select 'grant ' || case relkind when 'S' then 'sequence' else 'relation' end as kind, relname::text as name,
         coalesce(relacl, pg_catalog.acldefault((case relkind when 'S' then 's' else 'r' end)::"char", relowner)) as acl
  from rels
  union all
  select 'grant function', sig, coalesce(proacl, pg_catalog.acldefault('f', proowner)) from fns
  union all
  select 'grant column', r.relname || '.' || a.attname, a.attacl
  from rels r join pg_catalog.pg_attribute a on a.attrelid = r.oid where a.attacl is not null
  union all
  select 'default privileges', pg_catalog.pg_get_userbyid(d.defaclrole) || ' ' || d.defaclobjtype::text, d.defaclacl
  from pg_catalog.pg_default_acl d
  where d.defaclnamespace = 'public'::regnamespace and d.defaclrole = 'postgres'::regrole
),
catalog (kind, name, def) as (
  select 'extension', e.extname::text, n.nspname::text
  from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
  where n.nspname = 'public'
  union all
  select 'enum', t.typname::text, string_agg(e.enumlabel, ', ' order by e.enumsortorder)
  from pg_catalog.pg_type t join pg_catalog.pg_enum e on e.enumtypid = t.oid
  where t.typnamespace = 'public'::regnamespace group by t.typname
  union all
  select 'table', relname::text, 'rls=' || relrowsecurity || ' forced=' || relforcerowsecurity
  from rels where relkind in ('r', 'p')
  union all
  select 'column', r.relname || '.' || a.attname,
         concat_ws(' ', pg_catalog.format_type(a.atttypid, a.atttypmod),
                   case when a.attnotnull then 'not null' end,
                   'default ' || pg_catalog.pg_get_expr(d.adbin, d.adrelid),
                   'identity=' || nullif(a.attidentity::text, ''), 'generated=' || nullif(a.attgenerated::text, ''))
  from rels r
  join pg_catalog.pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  left join pg_catalog.pg_attrdef d on d.adrelid = r.oid and d.adnum = a.attnum
  where r.relkind in ('r', 'p')
  union all
  select 'constraint', r.relname || '.' || k.conname, pg_catalog.pg_get_constraintdef(k.oid)
  from rels r join pg_catalog.pg_constraint k on k.conrelid = r.oid
  union all
  select 'index', r.relname || '.' || ic.relname, pg_catalog.pg_get_indexdef(i.indexrelid)
  from rels r join pg_catalog.pg_index i on i.indrelid = r.oid
  join pg_catalog.pg_class ic on ic.oid = i.indexrelid
  union all
  select 'sequence', r.relname::text,
         concat_ws(' ', s.seqtypid::regtype, s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcycle)
  from rels r join pg_catalog.pg_sequence s on s.seqrelid = r.oid
  union all
  select 'view', relname::text,
         coalesce(array_to_string(reloptions, ','), 'no options') || E'\n' || pg_catalog.pg_get_viewdef(oid)
  from rels where relkind in ('v', 'm')
  union all
  select 'function', sig, pg_catalog.pg_get_functiondef(oid) from fns
  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, pg_catalog.pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text
  from pg_catalog.pg_trigger t
  where not t.tgisinternal and (t.tgrelid in (select oid from rels) or t.tgfoid in (select oid from fns))
  union all
  select 'policy', schemaname || '.' || tablename || '.' || policyname,
         concat_ws(' | ', permissive, cmd, array_to_string(array(select unnest(roles)::text order by 1), ','),
                   'using ' || qual, 'check ' || with_check)
  from pg_catalog.pg_policies where schemaname in ('public', 'storage')
  union all
  select 'bucket', id, concat_ws(' | ', name, public, file_size_limit, array_to_string(allowed_mime_types, ','))
  from storage.buckets
  union all
  select a.kind, a.name,
         string_agg(case x.grantee when 0 then 'public' else pg_catalog.pg_get_userbyid(x.grantee) end
                    || ':' || x.privilege_type || case when x.is_grantable then '*' else '' end, ', '
                    order by pg_catalog.pg_get_userbyid(x.grantee)::text collate "C", x.privilege_type collate "C")
  from acls a, pg_catalog.aclexplode(a.acl) x group by a.kind, a.name
)
select kind, name, replace(def, chr(13), '') as def
from catalog
order by kind collate "C", name collate "C", def collate "C";
