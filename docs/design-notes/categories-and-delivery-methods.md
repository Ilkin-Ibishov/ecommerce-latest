# Design note: categories and delivery methods (#259)

Status: owner direction 2026-12-10. Delivery is a one-to-one copy of dukanim.az (owner: "birə-bir eyni edək").
The category rules below are proposed from dukanim.az plus our own analysis; the bible marks them P until built.
Designs: canvas boards 38 (Kateqoriyalar), 39 (Çatdırılma), M17 (phone), 06 (checkout), 22 (category page).
Competitor source: dukanim.az admin, read on 2026-12-10 (Settings → Delivery, Products → Categories).

## 1. Delivery methods

**Today:** `site_settings.delivery_fee_azn` and `free_delivery_threshold_azn`; staff type the fee on each order after
it is placed (`delivery_fee_set`, `chk_orders_fee_before_dispatch`). There is no city list and no method list.

**Model (as dukanim.az):** a store has a list of delivery methods. Each method has:
- name (placeholder "Bakı daxili"), price in AZN, optional "free over" amount;
- optional earliest and latest days; when both are empty no estimate is shown;
- reach: the whole country, or only chosen cities;
- a "collection from the shop" flag (no address is asked) and an active flag; a list order.

Suggested tables: `delivery_methods` (`store_id`, `name`, `price`, `free_over` null, `eta_min_days` null,
`eta_max_days` null, `reach_all` bool, `is_pickup`, `is_active`, `position`) and `delivery_method_cities`
(`method_id`, `city`). Both store-scoped with RLS like every tenant table.

**Cities:** one fixed platform list of 73 cities in 13 groups, the same as dukanim.az. The checkout city field uses
this list, so every order gets a city (this closes the "city field on orders" question in STATUS).

| Group | Cities |
|---|---|
| Bakı və Abşeron | Bakı, Sumqayıt, Abşeron (Xırdalan), Xızı |
| Quba-Xaçmaz | Quba, Qusar, Xaçmaz, Şabran, Siyəzən |
| Şəki-Zaqatala | Şəki, Zaqatala, Balakən, Qax, Oğuz, Qəbələ |
| Dağlıq Şirvan | Şamaxı, İsmayıllı, Ağsu, Qobustan |
| Gəncə-Daşkəsən | Gəncə, Naftalan, Daşkəsən, Goranboy, Göygöl, Samux |
| Qazax-Tovuz | Qazax, Ağstafa, Tovuz, Şəmkir, Gədəbəy |
| Mərkəzi Aran | Mingəçevir, Yevlax, Ağdaş, Bərdə, Ucar, Zərdab, Kürdəmir, Ağcabədi |
| Şirvan-Salyan | Şirvan, Salyan, Neftçala, Hacıqabul, Sabirabad, Biləsuvar |
| Mil-Muğan | İmişli, Beyləqan, Saatlı |
| Lənkəran-Astara | Lənkəran, Astara, Masallı, Cəlilabad, Lerik, Yardımlı |
| Qarabağ | Xankəndi, Şuşa, Xocalı, Xocavənd, Ağdam, Tərtər, Füzuli, Cəbrayıl |
| Şərqi Zəngəzur | Laçın, Kəlbəcər, Qubadlı, Zəngilan |
| Naxçıvan | Naxçıvan, Şərur, Babək, Ordubad, Culfa, Kəngərli, Sədərək, Şahbuz |

**Checkout:** the customer picks a city, then sees only active methods that reach it, in list order. Fee = price, or
0 when "free over" is set and the goods subtotal after discounts reaches it. The server recomputes the fee; the
client value is never trusted. The order stores a copy: city, method id, method name, fee. Editing or deleting a
method never changes past orders. If no method reaches the city, the order cannot be placed. A store with no
active method cannot take orders: the admin shows "Hələ çatdırılma üsulu yoxdur. Müştərilər sifariş verə bilməz."
and the setup checklist keeps the delivery step open.

**Ready-made set** (one button on the empty list): Bakı daxili 5 AZN, free over 150, 1 day, Bakı · Sumqayıt və
Abşeron 7 AZN, free over 150, 1–2 days, Sumqayıt + Abşeron (Xırdalan) + Xızı · Rayonlara 10 AZN, free over 200,
2–4 days, the other 69 cities · Mağazadan götürmə, free, whole country. dukanim.az does not show its preset
prices; these values are ours.

**Validation:** name required; latest ≥ earliest; "only chosen cities" needs at least one city. The admin copy
(labels, empty state, delete dialog) is the dukanim.az Azerbaijani text; see board 39.

**Removed:** the per-order fee field, the "set the fee before a status change" block, the `delivery_fee_set`
notification and the two settings columns (after a data migration that keeps existing orders' fees).

## 2. Categories

**Today:** `categories` (`slug`, `icon_url`, `parent_id` with `ON DELETE SET NULL`) plus translations;
`product_categories` is many-to-many. The API already allows only two levels. The admin sorts alphabetically.
There is no status. Deleting a category leaves its products without one. A main category's page shows only its own
products, not its subcategories'.

**Rules**
1. Two levels only: main category and subcategory. A category cannot be its own parent; a parent must be a main
   category; a category that has subcategories stays a main category (same as dukanim.az and our API).
2. Every product belongs to exactly one category, main or sub (owner, 2026-12-10). The product form and the import
   require it. "Also show in" (dukanim.az's extra categories) is not in v1.
3. A main category may hold products directly and have subcategories at the same time.
4. A main category's page shows its own and all its subcategories' products, with chips "Hamısı" + each
   subcategory (with counts) at the top. Counts in the admin show the same total.
5. Status Aktiv / Gizli. A hidden category is not in the menu and its page does not open; its products stay in
   search and on their own links. Hiding a main category hides its subcategories. A category with no visible
   product is left out of the menu automatically.
6. Order is manual (`position` within the same parent). The storefront menu and chips follow it.
7. Link: generated from the Azerbaijani name (ə→e, ı→i, ö→o, ü→u, ş→s, ç→c, ğ→g), unique per store, editable.
   Changing the link of an existing category keeps the old one as a redirect.
8. Name in Azerbaijani is required; Russian and English fall back to it. The admin flags missing translations.
9. Image optional, 800×800 px square, shown in the home page "Kateqoriyalar" section.
10. Moving a subcategory under another parent moves its products with it.
11. Delete: an empty category is deleted after a confirm. With products, the owner must pick a target category; the
    products move and the category is deleted in one transaction. With subcategories, they become main categories
    with their products (nothing cascades). The audit log records the counts.
12. Import: column `category` as `Main > Sub`; missing categories are created (as built). Several categories in
    one cell: the first is used and the row gets a warning.

**Data changes (suggested):** `categories.position`, `categories.is_active`; `products.category_id` (required for
new and edited products) replacing `product_categories`; a migration that keeps the first linked category, and
lists products with none for the owner ("N məhsulun kateqoriyası yoxdur"). Update the dashboard "top categories"
query and the related-products query that read `product_categories`. One RPC deletes and moves in one step.

**Not in v1:** extra categories per product, collections, more than two levels, per-category filters.
