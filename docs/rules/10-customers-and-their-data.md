# §10. Customers and their data

D decided · B built · P proposed (needs the owner's yes) · O open. `[delegated …]` = Claude decided for the owner;
counts as D, the owner may veto. Sources in brackets. Index: `docs/business-rules.md`.

- D Order records with the customer's name, phone and address are kept as long as tax and returns need them
  (assumed 5 years, to confirm with the accountant). There is no in-app removal in v1: on a customer's request
  the name, phone and address are cleared by hand in the database on closed orders past the return window; items
  and amounts stay. An admin removal button comes after v1 [Ilkin 2026-12-13].
- D Messages to customers are only about their own order in v1. No marketing list or offers without a separate yes
  from the customer [delegated 2026-12-13]. No back-in-stock notice in v1: a sold-out product shows "Bitib" and a
  button to write the shop on WhatsApp; the notice comes after v1, with the customer's own yes [Ilkin 2026-12-13].
- D Reviews are in v1, from signed-in customers with a delivered order for that product. A new review stays hidden;
  the product page shows only approved ones. The owner or a seller approves or hides it, nobody edits it; only the
  owner deletes one. One review per customer per product (B in S12a) [delegated, Ilkin 2026-12-13].
