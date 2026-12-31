-- #818 (from the #911 review, docs/rules/05-counter.md §5): debt entries and return refund rows carry the moment they
-- are written, not their transaction's start.
-- The column default now() is the transaction's start. A repayment or write-off that waited on counter_debt_lock while
-- a return of a debt sale held it was stamped before that return's refund rows, though the return never counted it,
-- so reverse_counter_debt_entry refused its reversal (ST092). Every writer that takes the debt lock inserts these rows
-- after it, so clock_timestamp() at insert is after the lock and the order is exact. Writers that take no lock (a
-- return of a sale with no debt, a return of an online order) only get a slightly later time than now().
-- Only the defaults change: rows already written keep their times, an insert that names created_at keeps it, and the
-- refund rows of a return of an online order (no lock, customer_return_post) take the insert's moment too.
-- The same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261231130000_debt_entry_lock_time.down.sql

ALTER TABLE public.counter_debt_entries ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE public.customer_return_refunds ALTER COLUMN created_at SET DEFAULT clock_timestamp();
