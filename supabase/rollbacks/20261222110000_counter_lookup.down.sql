-- Deploy the API without the function first: GET /admin/counter/lookup calls it.
DROP FUNCTION public.counter_lookup(text, uuid);
