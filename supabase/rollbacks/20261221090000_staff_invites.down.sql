-- Rollback of 20261221090000_staff_invites.sql (#536). Not applied by any tool: run by hand on a branch
-- database only if the migration must be undone. Loses only invite history (no business data).
DROP TABLE public.staff_invites;
