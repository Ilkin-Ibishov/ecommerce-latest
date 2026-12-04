-- Schema objects this project owns, one row each (kind, name, def), in a stable order.
-- Run it on two databases and compare: equal output means no difference in the kinds listed below,
-- not an equal schema. Grants compared: schemas, relations, columns, sequences, functions, domains
-- and enums, and the default privileges of postgres. An empty search_path makes Postgres print
-- fully qualified names on every server. CR is stripped, because some live function bodies were
-- created with CRLF. Column order is ignored.
-- Left out on purpose: rls_auto_enable (see docs/audits/reproducible-database-notes.md), only
-- relations and functions owned by extensions (the other blocks do not filter them), comments,
-- table data, role attributes and memberships, aggregates, composite and range types, operators,
-- statistics objects, foreign servers, extensions installed in an excluded schema, event triggers
-- owned by supabase_admin, supabase_realtime_messages_publication, default privileges of roles
-- other than postgres, collations of domains and columns, table storage options, partition keys,
-- the difference between a publication column list that names every column and no list, and
-- everything in the excluded schemas apart from storage policies and buckets.
set search_path = '';

with
schemas as (
  select n.* from pg_catalog.pg_namespace n
  where n.nspname !~ '^pg_' and n.nspname not in (
    'information_schema', 'auth', 'storage', 'realtime', '_realtime', 'extensions', 'graphql',
    'graphql_public', 'vault', 'pgbouncer', 'pgsodium', 'pgsodium_masks', 'supabase_functions',
    'supabase_migrations', 'cron', 'net'
  )
),
rels as (
  select c.oid, c.relkind, c.relowner, c.relacl, c.reloptions,
         c.relrowsecurity, c.relforcerowsecurity, c.relreplident,
         case when s.nspname = 'public' then c.relname::text else s.nspname || '.' || c.relname end as relname
  from pg_catalog.pg_class c
  join schemas s on s.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm', 'S')
    and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_class'::regclass
                    and d.objid = c.oid and d.deptype = 'e')
),
fns as (
  select p.*,
         case when s.nspname = 'public' then '' else s.nspname || '.' end ||
         p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')' as sig
  from pg_catalog.pg_proc p
  join schemas s on s.oid = p.pronamespace
  where p.prokind in ('f', 'p') and (s.nspname <> 'public' or p.proname <> 'rls_auto_enable')
    and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_proc'::regclass
                    and d.objid = p.oid and d.deptype = 'e')
),
acls as (
  select 'grant ' || case relkind when 'S' then 'sequence' else 'relation' end as kind, relname::text as name,
         coalesce(relacl, pg_catalog.acldefault((case relkind when 'S' then 's' else 'r' end)::"char", relowner)) as acl
  from rels
  union all
  select 'grant schema', s.nspname::text, coalesce(s.nspacl, pg_catalog.acldefault('n', s.nspowner))
  from schemas s
  union all
  select 'grant type',
         case when s.nspname = 'public' then t.typname::text else s.nspname || '.' || t.typname end,
         coalesce(t.typacl, pg_catalog.acldefault('T', t.typowner))
  from pg_catalog.pg_type t
  join schemas s on s.oid = t.typnamespace
  where t.typtype in ('d', 'e')
  union all
  select 'grant function', sig, coalesce(proacl, pg_catalog.acldefault('f', proowner)) from fns
  union all
  select 'grant column', r.relname || '.' || a.attname, a.attacl
  from rels r join pg_catalog.pg_attribute a on a.attrelid = r.oid where a.attacl is not null
  union all
  select 'default privileges',
         pg_catalog.pg_get_userbyid(d.defaclrole) || ' ' || d.defaclobjtype::text ||
         case when d.defaclnamespace = 0 then ' all schemas'
              when s.nspname = 'public' then ''
              else ' ' || s.nspname end,
         d.defaclacl
  from pg_catalog.pg_default_acl d
  left join schemas s on s.oid = d.defaclnamespace
  where d.defaclrole = 'postgres'::regrole and (d.defaclnamespace = 0 or s.oid is not null)
),
catalog (kind, name, def) as (
  select 'schema', s.nspname::text, pg_catalog.pg_get_userbyid(s.nspowner)::text
  from schemas s
  union all
  select 'extension', e.extname::text, s.nspname::text
  from pg_catalog.pg_extension e join schemas s on s.oid = e.extnamespace
  union all
  select 'enum',
         case when s.nspname = 'public' then t.typname::text else s.nspname || '.' || t.typname end,
         string_agg(e.enumlabel, ', ' order by e.enumsortorder)
  from pg_catalog.pg_type t
  join pg_catalog.pg_enum e on e.enumtypid = t.oid
  join schemas s on s.oid = t.typnamespace
  group by s.nspname, t.typname
  union all
  select 'domain',
         case when s.nspname = 'public' then t.typname::text else s.nspname || '.' || t.typname end,
         concat_ws(' ',
                   pg_catalog.format_type(t.typbasetype, t.typtypmod),
                   case when t.typnotnull then 'not null' end,
                   'default ' || pg_catalog.pg_get_expr(t.typdefaultbin, 0),
                   (select string_agg(pg_catalog.pg_get_constraintdef(c.oid), ', ' order by c.conname collate "C")
                    from pg_catalog.pg_constraint c where c.contypid = t.oid and c.contype <> 'n'))
  from pg_catalog.pg_type t
  join schemas s on s.oid = t.typnamespace
  where t.typtype = 'd'
  union all
  select 'table', relname::text,
         'rls=' || relrowsecurity || ' forced=' || relforcerowsecurity || ' replica=' || relreplident::text ||
         coalesce(' ' || (select ic.relname from pg_catalog.pg_index i join pg_catalog.pg_class ic on ic.oid = i.indexrelid where i.indrelid = rels.oid and i.indisreplident), '')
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
  select 'rule', r.relname || '.' || rw.rulename,
         pg_catalog.pg_get_ruledef(rw.oid) || ' enabled=' || rw.ev_enabled::text
  from pg_catalog.pg_rewrite rw
  join rels r on r.oid = rw.ev_class
  where rw.rulename <> '_RETURN'
  union all
  select 'function', sig, pg_catalog.pg_get_functiondef(oid) from fns
  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, pg_catalog.pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text
  from pg_catalog.pg_trigger t
  where not t.tgisinternal and (t.tgrelid in (select oid from rels) or t.tgfoid in (select oid from fns))
  union all
  select 'event trigger', e.evtname::text,
         concat_ws(' ', e.evtevent, e.evtfoid::regprocedure::text,
                   (select string_agg(t, ',' order by t collate "C") from unnest(e.evttags) t),
                   pg_catalog.pg_get_userbyid(e.evtowner)::text, 'enabled=' || e.evtenabled::text)
  from pg_catalog.pg_event_trigger e
  where pg_catalog.pg_get_userbyid(e.evtowner) <> 'supabase_admin'
  union all
  select 'policy', schemaname || '.' || tablename || '.' || policyname,
         concat_ws(' | ', permissive, cmd, array_to_string(array(select unnest(roles)::text order by 1), ','),
                   'using ' || qual, 'check ' || with_check)
  from pg_catalog.pg_policies where schemaname in (select nspname from schemas) or schemaname = 'storage'
  union all
  select 'publication', p.pubname::text,
         concat_ws(' ', pg_catalog.pg_get_userbyid(p.pubowner)::text,
                   'alltables=' || p.puballtables,
                   'insert=' || p.pubinsert,
                   'update=' || p.pubupdate,
                   'delete=' || p.pubdelete,
                   'truncate=' || p.pubtruncate,
                   'viaroot=' || p.pubviaroot)
  from pg_catalog.pg_publication p
  where p.pubname <> 'supabase_realtime_messages_publication'
  union all
  select 'publication table',
         pt.pubname || '.' || case when pt.schemaname = 'public' then pt.tablename else pt.schemaname || '.' || pt.tablename end,
         concat_ws(' ',
                   (select string_agg(a, ', ' order by a collate "C") from unnest(pt.attnames) a),
                   case when pt.rowfilter is not null then 'where ' || pt.rowfilter end)
  from pg_catalog.pg_publication_tables pt
  where pt.pubname <> 'supabase_realtime_messages_publication'
  union all
  select 'publication schema', p.pubname || '.' || n.nspname, n.nspname::text
  from pg_catalog.pg_publication_namespace pn
  join pg_catalog.pg_publication p on p.oid = pn.pnpubid
  join pg_catalog.pg_namespace n on n.oid = pn.pnnspid
  where p.pubname <> 'supabase_realtime_messages_publication'
  union all
  select 'bucket', id, concat_ws(' | ', name, public, file_size_limit, array_to_string(allowed_mime_types, ','))
  from storage.buckets
  union all
  select a.kind, a.name,
         coalesce(string_agg(case x.grantee when 0 then 'public' else pg_catalog.pg_get_userbyid(x.grantee) end
                    || ':' || x.privilege_type || case when x.is_grantable then '*' else '' end, ', '
                    order by pg_catalog.pg_get_userbyid(x.grantee)::text collate "C", x.privilege_type collate "C"), 'none')
  from acls a left join lateral pg_catalog.aclexplode(a.acl) x on true group by a.kind, a.name
)
select kind, name, replace(def, chr(13), '') as def
from catalog
order by kind collate "C", name collate "C", def collate "C";
