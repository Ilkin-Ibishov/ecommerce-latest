-- #812 ACC-01: a foreign key between two tenant tables carries store_id on both sides, so a row can point only at a
-- row of its own store (every one does today: composite (store_id, id) keys). A new FK on the bare id fails here.
-- Keys to stores itself and to tables without store_id (the RBAC catalog, auth.users) are out of scope.
begin;
create extension if not exists pgtap with schema extensions;
select plan(1);

select is_empty($$
  select c.conname, c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent
  from pg_constraint c
  join pg_attribute ca on ca.attrelid = c.conrelid and ca.attname = 'store_id' and not ca.attisdropped
  join pg_attribute pa on pa.attrelid = c.confrelid and pa.attname = 'store_id' and not pa.attisdropped
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace and c.confrelid <> 'public.stores'::regclass
    and not exists (select 1 from unnest(c.conkey, c.confkey) as k(child_col, parent_col)
                    where k.child_col = ca.attnum and k.parent_col = pa.attnum)
$$, 'ACC-01 every foreign key between tenant tables includes store_id on both sides');

select * from finish();
rollback;
