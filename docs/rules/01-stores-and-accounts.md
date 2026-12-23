# §1. Stores and accounts

Status letters and sources: `docs/business-rules.md`.

- D One database, `store_id` on every row; one account and phone per store [decisions 2026-11-30].
- D Phone and password sign-in; WhatsApp code only to sign up, to reset, or to confirm an online order
  [Ilkin 2026-12-14, decisions; order Ilkin 2026-12-22, #588].
- D A customer orders with a number confirmed by a WhatsApp code; the right code signs them in, creating the account
  when there is none, and places the order. A typed number alone never signs anyone in, and the screen never says
  whether it has an account. Checkout offers the code first and "Şifrəm var" beside it, and no new password. If the
  code is late it shows the shop's phone [Ilkin 2026-12-22, #588]. Built in #588. Replaces "customers may order as guests".
- D Sign-in code limits (#615, owner 2026-12-23): after a confirmed code the customer stays signed in on that device
  for at least 30 days: the browser keeps the session and refreshes it, and the project sets no session time limit
  (Supabase Auth `sessions.timebox`, unset), so a signed-in checkout asks no code. Resending waits 60 seconds with a
  countdown. At most 5 codes per phone number per day; the 6th request is refused with the shop's phone shown.
- D A deleted store is soft-deleted for 30 days, then purged [decisions, store-deletion].
- D Own domain: in v1, Pro plan only (not Start, Biznes or the free trial). Only the owner adds or removes it, in
  admin. It works once our TXT check passes and the certificate is issued; the platform subdomain keeps working. A
  domain belongs to one store. A store that leaves Pro keeps its domain to the end of the paid month, then only the
  subdomain works [Ilkin 2026-12-13]. Steps and hosting: `docs/archive/design-notes/custom-domains.md`.
  B API built in S15 [delegated 2026-12-13]: apex plus www redirect; a daily platform job removes the domain 3 days
  after Pro ends (the same grace as "I paid") and the subdomain is primary again.
- D Roles: owner (everything, never locked out), employee with one store role, courier (own deliveries only). A store
  role is the owner's editable copy of a read-only template (Satıcı, Kassir, Sifariş operatoru, Anbardar, Marketoloq,
  Mühasib, Menecer); a new employee gets the default role Satıcı, which keeps the old seller's rights. In code `admin`
  = owner, `staff` + `users.store_role_id` = employee. Who may do what:
  `docs/design-notes/roles-and-permissions.md` [owner 2026-12-09, [delegated 2026-12-13], RBAC v1 Ilkin 2026-12-20].
  Supersedes "no Menecer or Anbardar role in v1" [Ilkin 2026-12-13, stock audit Q16] (S8).
- D A seller types a goods receipt's invoice cost and confirms the receipt but never sees average cost or margin: cost
  fields are write-only for sellers [Ilkin 2026-12-13, stock audit Q3; delegated 2026-12-13, S3]. A seller makes no minus stock correction outside a stocktake; they
  send the owner a request [Ilkin 2026-12-13, stock audit Q4]. A seller cannot release an order's stock reservation
  [Ilkin 2026-12-13, stock audit Q9].
- D Owner only: cancel an order, change the plan, add or remove staff, approve a discount above the limit, cancel a
  goods receipt, confirm a stocktake, write stock off, enter or void expenses, approve a cash difference over 5 AZN,
  approve a seller's return, approve a debt over the limit, write a debt off, confirm a courier hand-over a seller
  accepted, see cost price and profit [delegated 2026-12-13; debt and hand-over Ilkin 2026-12-13, persona review].
  Since RBAC v1 the owner can give most of these to a store role through a key; whoever holds the approving key
  approves (S29). The plan, settings, roles and the audit log stay owner only (roles-and-permissions §2).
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
