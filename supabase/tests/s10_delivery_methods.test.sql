-- Slice S10 (docs/archive/tasks/s10-delivery.md AC 1-3): the cities list, the owner's delivery methods and the ready-made set.
-- Ids use the prefix 00000000-0000-4000-8000-0000000010. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- AC1: one list of 73 cities in 13 groups, the same for every store.
select is((select count(*)::int from public.delivery_cities()), 73, 'AC1 73 cities');
select is((select count(distinct region)::int from public.delivery_cities()), 13, 'AC1 in 13 groups');
select is((select name from public.delivery_cities() limit 1), 'Bakı', 'AC1 Bakı comes first');
select ok(has_function_privilege('anon', 'public.delivery_cities()', 'EXECUTE'), 'AC1 anyone may read the cities');
select is(array[public.is_delivery_city('Şuşa'), public.is_delivery_city('Atlantis'), public.is_delivery_city(null)], array[true, false, false], 'AC1 a name is on the list or not');
select ok(not has_table_privilege('anon', 'public.delivery_methods', 'SELECT'), 'AC2 anon does not read methods directly');

-- AC3: the ready-made set on an empty store.
select is(public.add_delivery_preset(), 4, 'AC3 the ready-made set adds four methods');
select is((select string_agg(name || ':' || price || ':' || coalesce(free_over::text, '-') || ':' || reach_all || ':' || is_pickup, ', '
  order by position) from public.delivery_methods where store_id = public.default_store_id()),
  'Bakı daxili:5.00:150.00:false:false, Sumqayıt və Abşeron:7.00:150.00:false:false, Rayonlara:10.00:200.00:false:false, Mağazadan götürmə:0.00:-:true:true',
  'AC3 the set matches the rules');
select is((select count(*)::int from public.delivery_method_cities c join public.delivery_methods m on m.id = c.method_id
  where m.name = 'Rayonlara'), 69, 'AC3 Rayonlara reaches the other 69 cities');
select is((select count(*)::int from public.delivery_cities() d where not exists (
  select 1 from public.delivery_method_cities c join public.delivery_methods m on m.id = c.method_id
  where c.city = d.name and not m.is_pickup)), 0, 'AC3 every city is reached by one paid method');
select throws_ok($$select public.add_delivery_preset()$$, 'DL041', null, 'AC3 the set is refused once the store has methods');

-- AC2: the owner adds and changes methods; bad input is refused as a whole.
create function pg_temp.save(p_id uuid, p_data jsonb) returns uuid language sql as $$ select public.save_delivery_method(p_data, p_id) $$;
select throws_ok($$select pg_temp.save(null, '{"name":"  ","price":3}')$$, 'DL040', null, 'AC2 a name is required');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":-1}')$$, 'DL040', null, 'AC2 a price below 0 is refused');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":"abc"}')$$, 'DL040', null, 'AC2 a price must be a number');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":3,"free_over":0}')$$, 'DL040', null, 'AC2 free over must be above 0');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":3,"eta_min_days":2}')$$, 'DL040', null, 'AC2 days come in pairs');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":3,"eta_min_days":3,"eta_max_days":1}')$$, 'DL040', null,
  'AC2 the latest day is not before the earliest');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":3,"reach_all":false,"cities":[]}')$$, 'DL040', null,
  'AC2 a method that does not reach everywhere names a city');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":3,"reach_all":false,"cities":["Atlantis"]}')$$, 'DL040', null,
  'AC2 an unknown city is refused');
select throws_ok($$select pg_temp.save('00000000-0000-4000-8000-000000100fff', '{"name":"X","price":3}')$$, 'DL042', null,
  'AC2 changing a method that is not there is refused');

create temp table s10m as select pg_temp.save(null, '{"name":" Ekspress ","price":12.5,"reach_all":false,"cities":["Bakı","Gəncə","Bakı"],"eta_min_days":0,"eta_max_days":0}') as id;
select is((select row(name, price, reach_all, position, eta_min_days, eta_max_days)::text from public.delivery_methods where id = (select id from s10m)),
  '(Ekspress,12.50,f,4,0,0)', 'AC2 a new method is trimmed and goes last');
select is((select array_agg(city order by city) from public.delivery_method_cities where method_id = (select id from s10m)),
  array['Bakı', 'Gəncə'], 'AC2 its cities are kept once each');
select lives_ok($$select pg_temp.save((select id from s10m), '{"name":"Ekspress","price":15,"reach_all":true,"is_active":false}')$$,
  'AC2 the owner changes a method');
select is((select row(price, reach_all, is_active)::text from public.delivery_methods where id = (select id from s10m)),
  '(15.00,t,f)', 'AC2 the change is saved');
select is((select count(*)::int from public.delivery_method_cities where method_id = (select id from s10m)), 0,
  'AC2 a method that reaches everywhere keeps no city list');

-- The fee rule: the price, or 0 once the goods reach "free over".
select is(array[public.delivery_fee_for(5, 150, 149.99), public.delivery_fee_for(5, 150, 150), public.delivery_fee_for(5, null, 1000)],
  array[5, 0, 5]::numeric[], 'fee: price below free over, 0 at or above it, always the price without it');
select ok(not has_function_privilege('authenticated', 'public.save_delivery_method(jsonb, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.add_delivery_preset()', 'EXECUTE'), 'only the API may change methods');

select * from finish();
rollback;
