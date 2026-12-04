-- Staff may insert only clean draft receipts. 20261104100000 defines this policy with the three
-- posting conditions, but the baseline (pulled from the test project) has a version without them, so
-- staff could insert a draft with posted_by, posted_at and transaction_id set. The staff UPDATE
-- policy already has all three. Existing rows are not touched.
alter policy "GoodsReceipts: staff draft insert" on public.goods_receipts
  with check (
    exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'staff')
    and status = 'draft'
    and posted_by is null
    and posted_at is null
    and transaction_id is null
  );
