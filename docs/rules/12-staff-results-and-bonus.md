# §12. Staff results and bonus

Status letters and sources: `docs/business-rules.md`.

- D Till sale: the cashier, or another active staff or admin [Ilkin 2027-01-01].
- D Admin order: `orders.entered_by`. No seller field [Ilkin 2027-01-01].
- D Storefront order: no seller until `sales.attribute` assigns one [Ilkin 2027-01-01].
- D Hold pick-up keeps `reservations.created_by` while that person is still an allowed seller, and otherwise credits the cashier [Asiman 2027-01-02].
- D One seller per sale or order. A change needs `sales.attribute` and a reason [Ilkin 2027-01-01].
- D `staff_earnings_enabled` is on unless `false`. Off: EARN endpoints answer 404 `{ "error": "not_found" }` [Ilkin 2027-01-01].
