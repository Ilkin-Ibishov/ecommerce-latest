-- site_settings was a one-row table (id pinned to a fixed uuid). Since multi-tenancy each store has its own row
-- (unique store_id), so the pin makes self-serve activation of a second store fail in the seed step.
-- Applies cleanly to an empty database and to one with rows: it only removes a check, no row changes.
alter table public.site_settings drop constraint single_row;
