import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { AdminMenuContext } from "@/components/admin/admin-menu-context";
import { priceCounterSale } from "@workspace/counter-pricing";
import { Notice } from "@/components/ui/notice";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { LookupBox, type LookupBoxHandle } from "@/components/admin/counter/LookupBox";
import { FavoriteChips } from "@/components/admin/counter/FavoriteChips";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { FavoritesRow } from "@/components/admin/counter/FavoritesRow";
import { FavoritesDialog } from "@/components/admin/counter/FavoritesDialog";
import { ExpenseDialog } from "@/components/admin/counter/ExpenseDialog";
import { useCounterFavorites } from "@/components/admin/counter/useCounterFavorites";
import { useCounterCatalog } from "@/components/admin/counter/useCounterCatalog";
import { useCatalogMenu, useMenuRail } from "@/components/admin/counter/useCatalogMenu";
import { CatalogMenu, useEntryTitle } from "@/components/admin/counter/CatalogMenu";
import { CatalogList } from "@/components/admin/counter/CatalogList";
import { VariantPicker } from "@/components/admin/counter/VariantPicker";
import { CartLines } from "@/components/admin/counter/CartLines";
import { PickupPanel } from "@/components/admin/counter/PickupPanel";
import { CounterCheckoutPanel } from "@/components/admin/counter/CounterCheckoutPanel";
import { PaymentConfirmationModal } from "@/components/admin/counter/PaymentConfirmationModal";
import { ReceiptModal } from "@/components/admin/counter/ReceiptModal";
import { optionLabel, type CartLine, type LookupItem } from "@/components/admin/counter/types";
import { addQuantity, computeChange } from "@/components/admin/counter/counter-input";
import { isZeroLine, lineDiscountTooLarge, lineNet } from "@/components/admin/counter/line-discount";
import { discountLimitPassed, lineDiscountTotal } from "@/components/admin/counter/till-discounts";
import { RemovedLineBar } from "@/components/admin/counter/RemovedLineBar";
import { putBack, useRemovedLine } from "@/components/admin/counter/useRemovedLine";
import { useCounterSale } from "@/components/admin/counter/useCounterSale";
import { useTillPayment } from "@/components/admin/counter/useTillPayment";
import { reservedTakes, reservedTakesSignature } from "@/components/admin/counter/till-checks";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { Money } from "@/components/ui/money";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";

import { Button, dButtonVariants } from "@/components/ui/button";
import { D_PANEL, D_PANEL_TITLE } from "@/lib/design/d-classes";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
// The till (M3a). The cart lives here until Complete; posting the sale, its retry and outcome
// live in useCounterSale.
export default function CounterPage() {
  const { t } = useI18n();
  const [lines, setLines] = useState<CartLine[]>([]);
  // Questions "which variant?" still to be answered, oldest first. A list, because the next tap or scan can be answered
  // while the first question is open: closing or replacing it would lose a product without a word (#578).
  const [choices, setChoices] = useState<LookupItem[][]>([]);
  const picker = choices[0];
  const closePicker = () => setChoices((cur) => cur.slice(1));
  // A scan still in flight holds Complete. The onResults guard below reads the state of the
  // render the scan was sent from, so it cannot drop a late result: one landing after Complete
  // went into the already-sent cart and was cleared with it on success.
  const [lookupBusy, setLookupBusy] = useState(false);
  const lookup = useRef<LookupBoxHandle>(null);
  const { menuHidden } = useContext(AdminMenuContext);
  const prevMenuHiddenRef = useRef(menuHidden);
  useEffect(() => {
    if (prevMenuHiddenRef.current === menuHidden) return;
    prevMenuHiddenRef.current = menuHidden;
    lookup.current?.focus();
  }, [menuHidden]);
  const favorites = useCounterFavorites();
  const [editingFavorites, setEditingFavorites] = useState(false);
  // The product added last: its line is tinted and brought into view.
  const [newest, setNewest] = useState<{ variantId: string } | null>(null);
  const cart = useRef<HTMLElement>(null);
  const [discount, setDiscount] = useState("");
  const [tenderedAmount, setTenderedAmount] = useState("");
  const [zeroReason, setZeroReason] = useState("");
  const { can, allows, userId } = useAdminRole();
  // #613: a cash expense from the till, in a dialog; the cart stays as it is.
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expenseSaved, setExpenseSaved] = useState(false);
  // #541: seller limits (0.00 line, debt over limit) lift with discounts.override; selling needs counter.manage;
  // a new product from the till needs products.manage.
  const overridesLimits = can("discounts.override");
  // The cart the seller confirmed taking reserved units for; any change to those units asks again.
  const [confirmedTakes, setConfirmedTakes] = useState<string | null>(null);

  const priced = useMemo(() => priceCounterSale(
    lines.map((l, i) => ({ line_no: i + 1, variant_id: l.variant_id, quantity: l.quantity, charged_unit_price: l.unit_price, no_sale_discount: !!l.box_parts, discount: l.discount })),
    [], // S13: gift boxes replace the old till bundles; a box is one line at its own price.
    Number(discount) || 0,
  ), [lines, discount]);
  const till = useTillPayment(priced.total_amount);
  const lineDiscounts = lineDiscountTotal(priced);
  const { removed, remember, forget } = useRemovedLine();
  const hasZeroLine = lines.some(isZeroLine);
  const allowZeroPrice = overridesLimits && till.allowZeroPriceSale;
  const requiresZeroReason = allowZeroPrice && lines.length > 0 && (hasZeroLine || priced.total_amount <= 0);

  const {
    saleId, pending, outcome, setOutcome, showConfirm, setShowConfirm, completedReceipt, setCompletedReceipt,
    canDiscard, complete, handleOpenConfirm, discardAttempt, withdraw,
  } = useCounterSale({
    lines, displayedTotal: priced.total_amount, legs: till.legs,
    // S6 audit m3: the customer goes with the sale only when it has a debt leg.
    customerId: till.needsCustomer ? till.customer?.customer_id ?? null : null,
    discount, tenderedAmount, note: requiresZeroReason ? zeroReason : undefined,
    onPosted: () => {
      setLines([]);
      setNewest(null);
      forget();
      resetSale();
    },
    // S6 audit m4: a cart the seller has started since is kept; the withdrawn lines come back only to an empty cart.
    onWithdrawn: (sent) => {
      forget();
      setLines((cur) => (cur.length === 0 ? sent : cur));
    },
  });

  // What belongs to one customer's sale; a posted sale and an emptied receipt both forget it (gh-830, gh-834).
  function resetSale() {
    setConfirmedTakes(null);
    setDiscount("");
    setTenderedAmount("");
    setZeroReason("");
    till.reset();
  }

  // Every change of the receipt ends the offer to put a removed line back.
  const editLine = (key: string, change: Partial<CartLine>) => {
    forget();
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...change } : l)));
  };
  const removeLine = (key: string) => {
    remember(lines, key, { discount, tendered: tenderedAmount, payment: { choice: till.choice, split: till.split, customer: till.customer } });
    setLines((cur) => cur.filter((l) => l.key !== key));
    if (lines.length === 1) resetSale();
  };
  const restoreLine = () => {
    if (!removed) return;
    setLines((cur) => putBack(cur, removed));
    setNewest({ variantId: removed.line.variant_id });
    const { sale } = removed;
    if (sale) {
      // What was typed on the empty receipt since then is the seller's and stays.
      setDiscount((cur) => cur || sale.discount);
      setTenderedAmount((cur) => cur || sale.tendered);
      if (till.choice === "cash") till.restore(sale.payment);
    }
    forget();
    lookup.current?.focus();
  };

  const addItem = (item: LookupItem) => {
    if (pending || showConfirm) return;
    setOutcome(null);
    setExpenseSaved(false);
    forget();
    setNewest({ variantId: item.variant_id });
    setLines((cur) => {
      const existing = cur.find((l) => l.variant_id === item.variant_id);
      if (existing) return cur.map((l) => (l === existing ? { ...l, quantity: addQuantity(l.quantity, item.pack_quantity) } : l));
      return [...cur, {
        key: crypto.randomUUID(), variant_id: item.variant_id, title: item.title, options: optionLabel(item.options),
        quantity: addQuantity(0, item.pack_quantity), unit_price: item.price, list_price: item.price, on_hand: item.on_hand, available: item.available,
        reserved_quantity: item.reserved_quantity, reservations: item.reservations,
        box_parts: item.box_parts ?? null,
      }];
    });
  };

  // A new object for each add, so scanning the same product twice brings its line back into view both times.
  useEffect(() => {
    if (!newest) return;
    const row = Array.from(cart.current?.querySelectorAll<HTMLElement>("[data-variant]") ?? []).find((el) => el.dataset.variant === newest.variantId);
    row?.scrollIntoView?.({ block: "nearest" });
  }, [newest]);

  const takes = reservedTakes(lines);
  const takesSig = reservedTakesSignature(takes);
  const { sufficient, change: changeAmount } = computeChange(tenderedAmount, priced.total_amount);
  const hasValidCashTender = till.choice !== "cash" || sufficient;

  const lookupDisabled = pending || !!picker || showConfirm || !!completedReceipt || editingFavorites || expenseOpen;
  const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0);

  // TILL-1: the left menu and its lists. A choice in a list works as a scan; the catalogue is read again after each
  // sale and when a list opens, so quantities stay fresh.
  const catalog = useCounterCatalog();
  const { reload: reloadCatalog } = catalog;
  // The hook reads it once on arrival; after that, again with each new sale.
  const firstSale = useRef(saleId);
  useEffect(() => { if (saleId !== firstSale.current) void reloadCatalog(); }, [saleId, reloadCatalog]);
  // A pick from a list until its answer lands: the favourites stay out of the empty receipt meanwhile, or they would
  // appear under the pointer and the second click of a double click would add one.
  const [listPickPending, setListPickPending] = useState(false);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !lookupBusy) setListPickPending(false);
    wasBusy.current = lookupBusy;
  }, [lookupBusy]);
  const menu = useCatalogMenu({
    catalog: catalog.catalog, favorites: favorites.items,
    onOpen: () => void reloadCatalog(),
    onPick: (id) => { setListPickPending(true); lookup.current?.lookupProduct(id); },
    onClosed: () => lookup.current?.focus(),
  });
  const { dismiss: dismissList } = menu;
  useEffect(() => { if (lookupDisabled) dismissList(); }, [lookupDisabled, dismissList]);
  const entryTitle = useEntryTitle();
  const listId = useId();
  const hasMenu = menu.entries.length > 0;
  const showRail = useMenuRail(hasMenu, catalog.settled && favorites.settled, userId);
  // #943 A4: a phone shows favourites as "+" buttons above the receipt instead, on every sale.
  const phone = usePhoneLayout();
  const favoritesInReceipt = !phone && lines.length === 0 && !menu.open && !listPickPending && (favorites.items?.length ?? 0) > 0;

  return (
    <div className="space-y-4 md:space-y-5">
      {/* TILL-1: the sales list is the module's own tab beside this page, so the header has no link to it. */}
      <AdminPageHeader
        title={t("Admin.Counter.title")}
        subtitle={t("Admin.SellUi.counterSubtitle")}
        actions={allows("counter.manage|money.out") && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => { setExpenseSaved(false); setExpenseOpen(true); }}>
            {t("Admin.Money.cashExpenseTitle")}
          </Button>
        )}
      />
      <div className={cn("grid items-start gap-5 md:gap-6",
        showRail ? "lg:grid-cols-[172px_minmax(0,1fr)_minmax(340px,400px)]" : "lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]")}>
        {showRail && (
          <div className="hidden lg:sticky lg:top-16 lg:block lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto"
            aria-hidden={hasMenu ? undefined : true}>
            {hasMenu && <CatalogMenu entries={menu.entries} openKey={menu.open?.key ?? null} listId={listId} layout="rail"
              disabled={lookupDisabled} onChoose={menu.choose} />}
          </div>
        )}
        <div className="min-w-0 space-y-4 md:space-y-5">
          {expenseSaved && <Notice tone="success">{t("Admin.Money.expenseSaved")}</Notice>}
          <LookupBox
            ref={lookup}
            disabled={lookupDisabled}
            resetSignal={saleId}
            canCreateProduct={can("products.manage")}
            onBusyChange={setLookupBusy}
            onInput={menu.dismiss}
            onResults={(items) => {
              if (pending || showConfirm) return;
              items.length === 1 ? addItem(items[0]) : setChoices((cur) => [...cur, items]);
            }}
          />
          {hasMenu && (
            <div className="lg:hidden">
              <CatalogMenu entries={menu.entries} openKey={menu.open?.key ?? null} listId={listId} layout="strip"
                disabled={lookupDisabled} onChoose={menu.choose} />
            </div>
          )}
          <div className="relative">
            {menu.open && (
              <CatalogList key={menu.open.key} id={listId} title={entryTitle(menu.open)} rows={menu.rows} disabled={lookupDisabled}
                onPick={menu.pick} onClose={menu.close}
                {...(menu.open.kind === "favorites" && can("products.manage")
                  ? { editLabel: t("Admin.Counter.favoritesEdit"), onEdit: () => setEditingFavorites(true) } : {})} />
            )}
            {/* Not right after a list pick: the list closes under the finger, and a double tap would add a favourite. */}
            {phone && !menu.open && !listPickPending && (
              <FavoriteChips items={favorites.items} canEdit={can("products.manage")} disabled={lookupDisabled}
                onPick={(id) => lookup.current?.lookupProduct(id)} onEdit={() => setEditingFavorites(true)} />
            )}
            <section ref={cart} aria-labelledby="till-cart" className={cn(D_PANEL, "md:p-5")}>
              <div className="flex items-baseline justify-between gap-3 border-b border-border pb-3">
                <h2 id="till-cart" className={D_PANEL_TITLE}>{t("Admin.SellUi.cartTitle")}</h2>
                <span className="tabular text-sm text-muted-foreground">{t("Admin.SellUi.cartCount").replace("{count}", String(itemCount))}</span>
              </div>
              {favoritesInReceipt
                ? <FavoritesRow items={favorites.items} canEdit={can("products.manage")} disabled={lookupDisabled}
                    onPick={(id) => lookup.current?.lookupProduct(id)} onEdit={() => setEditingFavorites(true)} />
                : <CartLines lines={lines} nets={lines.map(lineNet)}
                  discounts={priced.lines.map((l) => l.line_discount)} locked={pending}
                  allowZeroPrice={allowZeroPrice} overridesLimits={overridesLimits}
                  onQuantity={(key, quantity) => editLine(key, { quantity })}
                  onPrice={(key, unit_price) => editLine(key, { unit_price })}
                  onDiscount={(key, d) => editLine(key, { discount: d })}
                  onRemove={removeLine}
                  onCounted={(key, counted_quantity) => editLine(key, { counted_quantity })}
                  newestVariantId={newest?.variantId} />}
              <RemovedLineBar title={removed?.line.title ?? null} disabled={lookupDisabled} onRestore={restoreLine} />
              {lines.length === 0 && favorites.items?.length === 0 && (
                <FavoritesRow items={favorites.items} canEdit={can("products.manage")} disabled={lookupDisabled}
                  onPick={(id) => lookup.current?.lookupProduct(id)} onEdit={() => setEditingFavorites(true)} />
              )}
            </section>
          </div>
          {/* Phone: the total stays in reach at the bottom and jumps to the payment block below the cart. */}
          {lines.length > 0 && (
            <StickyActionBar className="lg:hidden">
              <a href="#till-checkout" className={cn(dButtonVariants(), "min-h-12 w-full justify-between text-base md:min-h-12")}>
                <span>{t("Admin.SellUi.goToPayment")}</span>
                <Money value={priced.total_amount} />
              </a>
            </StickyActionBar>
          )}
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-16">
          {!can("counter.manage") && <Notice tone="info">{t("Admin.Counter.viewOnly")}</Notice>}
          {can("counter.manage") && <CounterCheckoutPanel
            priced={priced}
            overridesLimits={overridesLimits}
            discount={discount}
            onDiscountChange={setDiscount}
            till={till}
            tenderedAmount={tenderedAmount}
            onTenderedAmountChange={setTenderedAmount}
            hasValidCashTender={hasValidCashTender}
            changeAmount={changeAmount}
            pending={pending}
            outcome={outcome}
            hasLines={lines.length > 0}
            lookupBusy={lookupBusy}
            onCompleteClick={handleOpenConfirm}
            onViewReceipt={(id) => setCompletedReceipt({ id })}
            onWithdraw={(id) => void withdraw(id)}
            onDiscard={discardAttempt}
            canDiscard={canDiscard}
            reservedTakes={takes}
            reservedConfirmed={takes.length > 0 && confirmedTakes === takesSig}
            onReservedConfirmedChange={(ok) => setConfirmedTakes(ok ? takesSig : null)}
            hasZeroLine={hasZeroLine}
            lineDiscountTooLarge={lines.some(lineDiscountTooLarge)}
            lineDiscounts={lineDiscounts}
            hasBox={lines.some((l) => !!l.box_parts)}
            limitPassed={overridesLimits ? null : discountLimitPassed(lines, priced, till.discountLimitPct)}
          />}
          {allows("orders.manage|counter.manage") && <PickupPanel />}
        </aside>

        {picker && <VariantPicker items={picker} onPick={(item) => { closePicker(); addItem(item); }} onClose={closePicker} />}

        {editingFavorites && favorites.items && (
          <FavoritesDialog items={favorites.items} onAdd={favorites.add} onRemove={favorites.remove}
            onClose={() => setEditingFavorites(false)} onClosed={() => lookup.current?.focus()} />
        )}

        {expenseOpen && (
          <ExpenseDialog userId={userId} onSaved={() => { setExpenseOpen(false); setExpenseSaved(true); }}
            onClose={() => setExpenseOpen(false)} onClosed={() => lookup.current?.focus()} />
        )}

        <PaymentConfirmationModal
          open={showConfirm}
          onClose={() => setShowConfirm(false)}
          onConfirm={() => void complete()}
          totalAmount={priced.total_amount}
          lineDiscounts={lineDiscounts}
          saleDiscount={priced.owner_discount}
          till={till}
          tenderedAmount={tenderedAmount}
          onTenderedAmountChange={setTenderedAmount}
          pending={pending}
          requiresReason={requiresZeroReason}
          reason={zeroReason}
          onReasonChange={setZeroReason}
        />

        <ReceiptModal
          saleId={completedReceipt?.id ?? null}
          tendered={completedReceipt?.tendered}
          change={completedReceipt?.change}
          onClose={() => setCompletedReceipt(null)}
        />
      </div>
    </div>
  );
}
