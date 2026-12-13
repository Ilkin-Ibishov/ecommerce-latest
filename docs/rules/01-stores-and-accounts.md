# §1. Stores and accounts

Status: **D** decided · **B** built · **P** proposed, needs the owner's yes · **O** open. `[delegated …]` = settled by
Claude for the owner; counts as D, the owner may veto. Source in brackets. Index: `docs/business-rules.md`.

- D One database, `store_id` on every row; one account and phone per store [decisions 2026-11-30].
- D Staff sign in by phone with a one-time code (WhatsApp or Telegram). No passwords [per-store auth].
- B Customers may order as guests. Sign-in is optional.
- D A deleted store is soft-deleted for 30 days, then purged [decisions, store-deletion].
- D A store can use its own domain in v1, only on our top plan (Pro), not on Start or Biznes and not during the
  free trial; only the owner adds or removes it, in admin. A store that leaves Pro keeps its domain until the end of the month it paid for, then only its subdomain works. It works once our TXT check passes and the certificate is issued; the platform subdomain
  keeps working. A domain belongs to one store [Ilkin 2026-12-13]. Steps and hosting: `docs/design-notes/custom-domains.md`.
- D Roles: owner (everything), seller (counter, orders, stock receipts and counts within limits), courier (own
  deliveries only). In code today `admin` = owner and `staff` = seller; courier is new. Every action and who may do
  it: `docs/design-notes/roles-and-permissions.md` [owner 2026-12-09, [delegated 2026-12-13]]. No manager
  ("Menecer") or warehouse ("Anbardar") role in v1 [Ilkin 2026-12-13, stock audit Q16].
- D A seller types a goods receipt's invoice cost but never sees average cost or margin; for a seller, cost fields
  are write-only [Ilkin 2026-12-13, stock audit Q3]. A seller makes no minus stock correction outside a stocktake: they send the owner a
  request [Ilkin 2026-12-13, stock audit Q4]. A seller cannot release an order's stock reservation [Ilkin 2026-12-13, stock audit Q9].
- D Only the owner can: cancel an order, change the plan, add or remove staff, approve a discount above the limit,
  cancel a goods receipt, confirm a stocktake, write stock off, enter or void expenses, approve a cash difference
  above 5 AZN, approve a seller's return, approve a debt over the limit, write a debt off, confirm a courier
  hand-over a seller accepted, and see cost price and profit [delegated 2026-12-13; debt and hand-over items
  Ilkin 2026-12-13, persona review].
- D A courier sees only orders assigned to them. The customer's phone is hidden 24 hours after delivery; a return
  pick-up is a new assignment and shows the phone again for that task only [delegated 2026-12-13].
- D Removing a staff member ends their sessions at once; their assigned deliveries go back to the owner's list. Their
  past sales, counts and closes keep their name [delegated 2026-12-13].
- D Owner lock-out: the owner may add one recovery phone that can sign in as owner. If both phones are lost, the
  platform owner changes the owner phone after checking identity (store details, last plan invoice, a call); the
  change is logged and the old number gets a message [delegated 2026-12-13].
- D v1 has no store-facing automation: no reminders, digests or automatic cancels; pages compute what they need
  when they run. Nothing cancels, closes or expires by itself: an order, a reservation past its date, an approval
  request or a debt stays as it is until a person acts [Ilkin 2026-12-13, persona review]. Platform maintenance jobs (backup, purge of deleted stores, keep-awake, billing checks) are allowed
  [owner 2026-12-09, delegated 2026-12-10, reworded delegated 2026-12-13].
