-- Deploy the API without the functions first: GET /admin/receipts/:id calls them.
DROP FUNCTION public.receipt_landed_costs(uuid);
DROP FUNCTION public.last_purchase_costs(uuid[]);
