# §12. Staff results and bonus

Status letters and sources: `docs/business-rules.md`.

- D Till sale: the cashier, or another active staff or admin [Ilkin 2027-01-01].
- D Admin order: `orders.entered_by`. No seller field [Ilkin 2027-01-01].
- D Storefront order: no seller until `sales.attribute` assigns one [Ilkin 2027-01-01].
- D Hold pick-up defaults to `reservations.created_by` [Ilkin 2027-01-01].
- D One seller per sale or order. A change needs `sales.attribute` and a reason [Ilkin 2027-01-01].
- D `staff_earnings_enabled` is on unless `false`. Off: EARN endpoints answer 404 `{ "error": "not_found" }` [Ilkin 2027-01-01].
