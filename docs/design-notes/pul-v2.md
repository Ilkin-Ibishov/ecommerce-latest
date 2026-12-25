# Design note: Pul v2, the money module made simpler

The owner should see in a few seconds what needs them, where their money is and what the month has earned, with forms
behind buttons and the details one tap away. Research and decisions: the Pul best-practice doc
(https://claude.ai/artifact/3gyWGcfEQv9kHc8K7vLY2W); screens: page "Pul modulu · yeni quruluş" on the main design
canvas (https://claude.ai/artifact/5BJqwKreTXnyuZy3sA1c3S). The owner agreed to start with PR1 on 2026-12-24.

## Plan, one PR each
1. **Xülasə and forms behind buttons (this PR).** Frontend only, no API change.
2. Alınacaq pul: one tab for what couriers hold and what customers owe.
3. Kassa and Qazanc: the till page split from the profit report; Qazanc answers three questions in sentences, no chart,
   with Bu gün / 7 gün / Bu ay / Dövr seç (a full month compares with the previous full month, any other range with
   the same number of days just before it).
4. Bank tab, and the card commission moved to Settings, after #407 (bank branch #608/#609) lands.

## PR1
- **Sizdən gözləyir** (`attention.ts`, `AttentionList.tsx`): at most three cards, most urgent first, each with what is
  wrong and the one step that fixes it; nothing on a quiet day. Rules: the till not closed for a day or more, a courier
  holding cash for a delivered order two days or more, a customer over their debt limit, the bank unchecked a week,
  sold lines without a cost. Shown on the money page and on Bu gün.
- **Pul haradadır** in two groups: Əlimizdə (till, bank) and Gələcək (card money on its way, couriers, customers).
- **Bu ay**: sales, expenses, net profit, "of every 100 AZN of sales X was left", and the change against the same days
  of last month (`sameDaysLastMonth`).
- The period picker, the tiles, the profit block, money in by day and the expense list move into a closed
  "Ətraflı hesabat". The bank panel stays at `#bank` until PR4.
- "Xərc yaz" opens a sheet on every screen size; on Kassa, "Pul qoy / götür" and "Kassadan xərc" open sheets.
- Data: `useMoneyPlaces` reads the existing routes (cash box, bank, courier holdings, counter debts) in parallel; a part
  that fails is left out, never shown as 0. `CourierHeld.oldest` is the earliest delivered order a courier still holds.
- Tab names stay as they are, so the e2e access test is unchanged; the limits are fixed in code for now.

## PR2
- One Money tab **Alınacaq pul** (`/admin/money/receivable`) replaces the tabs "Kuryerdən pul" and "Borclar"; the
  hand-over and debt pages stay and keep that tab current. Couriers: what each holds, the oldest order's age and
  "Təhvil al" (opens the hand-over with the courier picked, `?courier=`), plus courier shortfalls. Customers: oldest
  debt first, over-limit in red, and "Xatırlat", which only opens WhatsApp on the owner's phone with a ready text.
  A seller without money.view sees the couriers without amounts. Orders are not pre-ticked on the hand-over yet,
  because each one still needs cash or card picked.

## PR3
- **Qazanc** tab (`/admin/money/profit`) replaces the "Profit report" tab; the per-product margins page stays under it.
  Bu gün / 7 gün / Bu ay chips and "Dövr seç" (a sheet with quick picks and two dates that shows the comparison
  period before "Göstər"). The page: the profit and "of every 100 AZN", a receipt (sales − cost of goods − expenses −
  bank commission = profit), three comparison sentences, where the sales money is (in, on debt, with couriers now),
  the best and the loss-making product, and the period's expense list. No chart. `profit-period.ts` holds the rule.
- The money page loses "Ətraflı hesabat": "Bu ay" links to Qazanc instead.
- **Kassa**: the last three closes, with their difference, under the till (owner view).
