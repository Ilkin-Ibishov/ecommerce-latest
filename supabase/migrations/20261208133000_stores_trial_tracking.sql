-- Seller free-trial tracking (#217). Both columns are nullable: existing stores have no trial and are never flagged.
alter table public.stores
  add column trial_ends_at timestamptz,
  add column trial_expired_at timestamptz;
