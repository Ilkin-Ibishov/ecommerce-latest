-- Rollback of 20261231130000_debt_entry_lock_time.sql: the defaults as they were before it.

ALTER TABLE public.counter_debt_entries ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.customer_return_refunds ALTER COLUMN created_at SET DEFAULT now();
