# §1. Stores and accounts

D decided · B built · P proposed (needs the owner's yes) · O open. `[delegated …]` = Claude decided for the owner;
counts as D, the owner may veto. Sources in brackets. Index: `docs/business-rules.md`.

- D One database, `store_id` on every row; one account and phone per store [decisions 2026-11-30].
- D Everyone signs in with phone and password. A WhatsApp code is used only to sign up, for the first password and
  for a forgotten password; it sets the new password in the same step. Changing to a different password ends every
  other session and sends a WhatsApp notice. The owner can clear a seller's or courier's password (their sessions
  end). Five wrong passwords make the phone wait 15, then 30, then 60 minutes [Ilkin 2026-12-14, details
  [delegated 2026-12-14]]. Customers: password optional for now, pending Ilkin's answer. Design:
  `docs/archive/design-notes/password-sign-in.md`.
- B Customers may order as guests. Sign-in is optional.
- D A deleted store is soft-deleted for 30 days, then purged [decisions, store-deletion].
- D Own domain: in v1, Pro plan only (not Start, Biznes or the free trial). Only the owner adds or removes it, in
  admin. It works once our TXT check passes and the certificate is issued; the platform subdomain keeps working. A
  domain belongs to one store. A store that leaves Pro keeps its domain to the end of the paid month, then only the
  subdomain works [Ilkin 2026-12-13]. Steps and hosting: `docs/design-notes/custom-domains.md`.
  B API built in S15 [delegated 2026-12-13]: apex plus www redirect; a daily platform job removes the domain 3 days
  after Pro ends (the same grace as "I paid") and the subdomain is primary again.
- D Roles: owner (everything), seller (counter, orders, stock receipts and counts within limits), courier (own
  deliveries only). In code today `admin` = owner and `staff` = seller; courier is new. Who may do what:
  `docs/design-notes/roles-and-permissions.md` [owner 2026-12-09, [delegated 2026-12-13]]. No manager ("Menecer")
  or warehouse ("Anbardar") role in v1 [Ilkin 2026-12-13, stock audit Q16].
- D A seller types a goods receipt's invoice cost but never sees average cost or margin: cost fields are write-only
  for sellers [Ilkin 2026-12-13, stock audit Q3]. A seller makes no minus stock correction outside a stocktake; they
  send the owner a request [Ilkin 2026-12-13, stock audit Q4]. A seller cannot release an order's stock reservation
  [Ilkin 2026-12-13, stock audit Q9].
- D Owner only: cancel an order, change the plan, add or remove staff, approve a discount above the limit, cancel a
  goods receipt, confirm a stocktake, write stock off, enter or void expenses, approve a cash difference over 5 AZN,
  approve a seller's return, approve a debt over the limit, write a debt off, confirm a courier hand-over a seller
  accepted, see cost price and profit [delegated 2026-12-13; debt and hand-over Ilkin 2026-12-13, persona review].
- D A courier sees only orders assigned to them. The customer's phone is hidden 24 hours after delivery; a return
  pick-up is a new assignment and shows the phone again for that task only [delegated 2026-12-13].
- D Removing a staff member ends their sessions at once; their assigned deliveries go back to the owner's list. Their
  past sales, counts and closes keep their name [delegated 2026-12-13].
- D Owner lock-out: the owner may add one recovery phone that can sign in as owner. If both phones are lost, the
  platform owner changes the owner phone after checking identity (store details, last plan invoice, a call); the
  change is logged and the old number gets a message [delegated 2026-12-13].
- D No store-facing automation in v1: no reminders, digests or automatic cancels; pages compute what they need when
  they run. Nothing cancels, closes or expires by itself: an order, a reservation past its date, an approval request
  or a debt waits until a person acts [Ilkin 2026-12-13, persona review]. Platform maintenance jobs (backup, purge
  of deleted stores, keep-awake, billing checks) are allowed [owner 2026-12-09, delegated 2026-12-10, reworded
  delegated 2026-12-13].
