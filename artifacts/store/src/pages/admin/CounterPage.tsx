import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { priceCounterSale } from "@workspace/counter-pricing";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { LookupBox } from "@/components/admin/counter/LookupBox";
import { VariantPicker } from "@/components/admin/counter/VariantPicker";
import { CartLines } from "@/components/admin/counter/CartLines";
import { PickupPanel } from "@/components/admin/counter/PickupPanel";
import { CounterCheckoutPanel } from "@/components/admin/counter/CounterCheckoutPanel";
import { PaymentConfirmationModal } from "@/components/admin/counter/PaymentConfirmationModal";
import { ReceiptModal } from "@/components/admin/counter/ReceiptModal";
import { optionLabel, type CartLine, type CounterBundle, type LookupItem } from "@/components/admin/counter/types";
import { addQuantity, computeChange } from "@/components/admin/counter/counter-input";
import { useCounterSale } from "@/components/admin/counter/useCounterSale";
import { useTillPayment } from "@/components/admin/counter/useTillPayment";
import { reservedTakes, reservedTakesSignature } from "@/components/admin/counter/till-checks";
import { bundleCartLines } from "@/components/admin/counter/bundle-lines";
import { useI18n } from "@/lib/i18n/context";

// The till (M3a). The cart lives here until Complete; posting the sale, its retry and outcome
// live in useCounterSale.
export default function CounterPage() {
  const { t } = useI18n();
  const [lines, setLines] = useState<CartLine[]>([]);
  const [bundles, setBundles] = useState<CounterBundle[]>([]);
  const [picker, setPicker] = useState<LookupItem[] | null>(null);
  // A scan still in flight holds Complete. The onResults guard below reads the state of the
  // render the scan was sent from, so it cannot drop a late result: one landing after Complete
  // went into the already-sent cart and was cleared with it on success.
  const [lookupBusy, setLookupBusy] = useState(false);
  const [discount, setDiscount] = useState("");
  const [tenderedAmount, setTenderedAmount] = useState("");
  const { isAdmin: isOwner } = useAdminRole();
  // The cart the seller confirmed taking reserved units for; any change to those units asks again.
  const [confirmedTakes, setConfirmedTakes] = useState<string | null>(null);

  useEffect(() => {
    adminFetch(apiUrl("/admin/counter/bundles")).then((r) => (r.ok ? r.json() : [])).then(setBundles).catch(() => {});
  }, []);

  const priced = useMemo(() => priceCounterSale(
    lines.map((l, i) => ({ line_no: i + 1, variant_id: l.variant_id, quantity: l.quantity, charged_unit_price: l.unit_price, bundle_id: l.bundle_id })),
    bundles.map((b) => ({ id: b.id, bundle_price: b.bundle_price, lines: b.lines })),
    Number(discount) || 0,
  ), [lines, bundles, discount]);
  const till = useTillPayment(priced.total_amount);

  const {
    saleId, pending, outcome, setOutcome, showConfirm, setShowConfirm, completedReceipt, setCompletedReceipt,
    canDiscard, complete, handleOpenConfirm, discardAttempt, withdraw,
  } = useCounterSale({
    lines, displayedTotal: priced.total_amount, legs: till.legs,
    // S6 audit m3: the customer goes with the sale only when it has a debt leg.
    customerId: till.needsCustomer ? till.customer?.customer_id ?? null : null,
    discount, tenderedAmount,
    onPosted: () => {
      setLines([]);
      setConfirmedTakes(null);
      setDiscount("");
      setTenderedAmount("");
      till.reset();
    },
    // S6 audit m4: a cart the seller has started since is kept; the withdrawn lines come back only to an empty cart.
    onWithdrawn: (sent) => setLines((cur) => (cur.length === 0 ? sent : cur)),
  });

  const addItem = (item: LookupItem) => {
    if (pending || showConfirm) return;
    setPicker(null);
    setOutcome(null);
    setLines((cur) => {
      const existing = cur.find((l) => l.variant_id === item.variant_id && !l.bundle_id);
      if (existing) return cur.map((l) => (l === existing ? { ...l, quantity: addQuantity(l.quantity, item.pack_quantity) } : l));
      return [...cur, {
        key: crypto.randomUUID(), variant_id: item.variant_id, title: item.title, options: optionLabel(item.options),
        quantity: addQuantity(0, item.pack_quantity), unit_price: item.price, list_price: item.price, on_hand: item.on_hand, available: item.available,
        reserved_quantity: item.reserved_quantity, reservations: item.reservations, bundle_id: null,
      }];
    });
  };

  const addBundle = (b: CounterBundle) => setLines((cur) => [...cur, ...bundleCartLines(b, () => crypto.randomUUID())]);

  const takes = reservedTakes(lines);
  const takesSig = reservedTakesSignature(takes);
  const { sufficient, change: changeAmount } = computeChange(tenderedAmount, priced.total_amount);
  const hasValidCashTender = till.choice !== "cash" || sufficient;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">{t("Admin.Counter.title")}</h1>
          {pending
            ? <span className="text-sm text-muted-foreground">{t("Admin.Counter.salesLink")}</span>
            : <Link href="/admin/counter/sales" className="text-sm text-brand underline">{t("Admin.Counter.salesLink")}</Link>}
        </div>
        <LookupBox
          disabled={pending || !!picker || showConfirm || !!completedReceipt}
          resetSignal={saleId}
          onBusyChange={setLookupBusy}
          onResults={(items) => {
            if (pending || showConfirm) return;
            items.length === 1 ? addItem(items[0]) : setPicker(items);
          }}
        />
        {bundles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {bundles.map((b) => (
              <button key={b.id} type="button" disabled={pending} onClick={() => addBundle(b)}
                className="rounded-full border border-border px-3 py-1 text-sm hover:bg-muted disabled:opacity-50">
                + {b.name}{b.bundle_price !== null && ` (${b.bundle_price.toFixed(2)} AZN)`}{b.available !== undefined && ` · ${b.available === null ? "—" : t("Admin.Counter.bundleAvailable").replace("{n}", String(b.available))}`}
              </button>
            ))}
          </div>
        )}
        <CartLines lines={lines} nets={priced.lines.map((l: { net_line_total: number }) => l.net_line_total)} locked={pending}
          onQuantity={(key, q) => setLines((cur) => cur.map((l) => (l.key === key ? { ...l, quantity: q } : l)))}
          onPrice={(key, p) => setLines((cur) => cur.map((l) => (l.key === key ? { ...l, unit_price: p } : l)))}
          onRemove={(key) => setLines((cur) => cur.filter((l) => l.key !== key))}
          onCounted={(key, n) => setLines((cur) => cur.map((l) => (l.key === key ? { ...l, counted_quantity: n } : l)))} />
      </div>

      <aside className="space-y-4">
        <CounterCheckoutPanel
          priced={priced}
          isOwner={isOwner}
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
        />
        <PickupPanel />
      </aside>

      {picker && <VariantPicker items={picker} onPick={addItem} onClose={() => setPicker(null)} />}

      <PaymentConfirmationModal
        open={showConfirm}
        onClose={() => setShowConfirm(false)}
        onConfirm={() => void complete()}
        totalAmount={priced.total_amount}
        till={till}
        tenderedAmount={tenderedAmount}
        onTenderedAmountChange={setTenderedAmount}
        pending={pending}
      />

      <ReceiptModal
        saleId={completedReceipt?.id ?? null}
        tendered={completedReceipt?.tendered}
        change={completedReceipt?.change}
        onClose={() => setCompletedReceipt(null)}
      />
    </div>
  );
}
