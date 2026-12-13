-- S2 (docs/tasks/s2-roles.md): the courier role. Only the CHECK changes; every stored role stays valid, so this
-- applies to an empty database and to one with rows. Couriers match no staff policy (they name staff or admin).
ALTER TABLE public.users DROP CONSTRAINT users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK ((role = ANY (ARRAY['customer'::text, 'staff'::text, 'courier'::text, 'admin'::text])));
