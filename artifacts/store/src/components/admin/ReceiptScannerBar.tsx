import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Barcode, Loader2, Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { enterAction } from "@/lib/receipt-entry";
import type { Unfinished } from "@/lib/receipt-review";
import { ReceiptEntryStatus } from "./receipt-entry/ReceiptEntryStatus";
import { ReceiptLookupList, optionId } from "./receipt-entry/ReceiptLookupList";
import { useReceiptEntries, type AddLine } from "./receipt-entry/useReceiptEntries";
import { useReceiptLookup } from "./receipt-entry/useReceiptLookup";
import { NewProductDialog } from "./receipt-entry/NewProductDialog";
import type { EntryProduct, FailedEntry } from "./receipt-entry/types";

interface ReceiptScannerBarProps {
  /** #541: the cost a holder of money.view reads back; anyone else types the invoice cost blind. */
  seesCost: boolean;
  /** counter.view: matches while typing and search by name. Without it only exact barcodes are found. */
  canLookup: boolean;
  /** products.manage: a product that is not found can be created here. */
  canCreateProduct?: boolean;
  /** The receipt itself is being confirmed or deleted. A line being saved never locks the bar. */
  disabled?: boolean;
  /** Where the next line stands on the receipt. */
  nextSortOrder: number;
  /** Saves one line; null when it was not saved. */
  onAddLine: AddLine;
  /** Reads the receipt again after lines were saved. */
  onRefresh: () => Promise<unknown>;
  /** Lines still on their way. */
  onPendingChange: (count: number) => void;
  /** What the bar still holds and the receipt does not: the confirm question names it. Must be stable. */
  onUnfinishedChange?: (unfinished: Unfinished) => void;
}

const FIELD = "w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary";

/** On a phone, taking the focus back after a tap on a button would open the keyboard (as in the till's LookupBox). */
const keepsKeyboardClosed = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches
  && !(document.activeElement instanceof HTMLInputElement);

/**
 * Entry of receipt lines from the keyboard or a barcode scanner. The box never locks: a scanner is a keyboard that
 * types fast and presses Enter, and the next code can come before the last line is saved.
 */
export function ReceiptScannerBar({ seesCost, canLookup, canCreateProduct = false, disabled, nextSortOrder, onAddLine, onRefresh, onPendingChange, onUnfinishedChange }: ReceiptScannerBarProps) {
  const { t } = useI18n();
  const listId = useId();
  const [text, setText] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [quantityRefused, setQuantityRefused] = useState(false);
  const [unitCost, setUnitCost] = useState("");
  /** What was not found and is being created: a red line, or the text in the box. */
  const [creating, setCreating] = useState<{ name: string; quantity: number; unitCost: number | undefined; failed?: FailedEntry } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  const lookup = useReceiptLookup(canLookup);
  const entries = useReceiptEntries({ canLookup, nextSortOrder, onAddLine, onRefresh, onPendingChange });

  const { list, searching, miss } = lookup;
  const stale = list !== null && list.forText !== text.trim();
  const { grown } = entries;
  const failedCount = entries.failed.length;
  useEffect(() => onUnfinishedChange?.({ text: text.trim(), failed: failedCount }), [onUnfinishedChange, text, failedCount]);

  const changeText = (value: string) => {
    setText(value);
    lookup.type(value);
    if (grown) entries.forgetGrown();
  };

  /** Null when the quantity is not a whole number from 1 up: it says so and goes back to it. An empty field is 1. */
  const typedNumbers = () => {
    const count = quantity.trim() === "" ? 1 : Number(quantity);
    if (!Number.isInteger(count) || count < 1) {
      setQuantityRefused(true);
      quantityInput.current?.focus({ preventScroll: true });
      return null;
    }
    const cost = unitCost.trim() === "" ? NaN : Number(unitCost);
    return { quantity: count, unitCost: Number.isFinite(cost) && cost >= 0 ? cost : undefined };
  };

  const changeQuantity = (value: string) => {
    setQuantity(value);
    setQuantityRefused(false);
  };

  const openCreate = (name: string) => {
    const numbers = typedNumbers();
    if (numbers) setCreating({ name, ...numbers });
  };

  const startAgain = () => {
    lookup.clear();
    setText("");
    changeQuantity("1");
    setUnitCost("");
  };

  const send = (what: EntryProduct | string) => {
    const numbers = typedNumbers();
    if (!numbers) return;
    entries.add(what, numbers.quantity, numbers.unitCost);
    startAgain();
    if (!keepsKeyboardClosed()) input.current?.focus({ preventScroll: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    const action = enterAction(text, list);
    if (action.kind === "add") send(action.item);
    else if (action.kind === "highlight") lookup.highlight(action.index);
    else if (action.kind === "queue") send(action.code);
    // Without the till's right there is no list to choose from: any text is tried as a barcode.
    else if (action.kind === "lookup" && !canLookup) send(action.text);
    else if (action.kind === "lookup") {
      const answer = await lookup.ask(action.text);
      // Only a barcode adds by itself; a name opened the list and waits for the next Enter.
      if (answer?.matched_by === "barcode" && answer.items.length === 1) send(answer.items[0]!);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && list && !stale) {
      e.preventDefault();
      lookup.move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (!list) setText("");
      lookup.clear();
    }
  };

  /** Digits that are no barcode but fit a product: back to the box with their own numbers, and the list opens. */
  const choose = (entry: FailedEntry) => {
    entries.remove(entry);
    setText(entry.name);
    changeQuantity(String(entry.quantity));
    setUnitCost(entry.unitCost === undefined ? "" : String(entry.unitCost));
    input.current?.focus({ preventScroll: true });
    void lookup.ask(entry.name);
  };

  const remove = (entry: FailedEntry) => {
    entries.remove(entry);
    if (!keepsKeyboardClosed()) input.current?.focus({ preventScroll: true });
  };

  const costLabel = t(seesCost ? "Admin.Receipts.unitCost" : "Admin.Receipts.invoiceCost");
  const status = searching ? t("Admin.Receipts.searching")
    : list && !stale ? t("Admin.Receipts.resultsCount").replace("{count}", String(list.items.length)) : "";

  return (
    <div className="space-y-2">
      <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] basis-full sm:flex-1 sm:basis-0">
          {searching
            ? <Loader2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
            : <Barcode size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />}
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={list !== null}
            aria-controls={list ? listId : undefined}
            aria-activedescendant={list && !stale && list.active >= 0 ? optionId(listId, list.active) : undefined}
            autoComplete="off"
            enterKeyHint="search"
            disabled={disabled}
            value={text}
            onChange={(e) => changeText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("Admin.Receipts.scanBarcode")}
            aria-label={t("Admin.Receipts.scanBarcode")}
            className={`${FIELD} pl-9 font-mono`}
            autoFocus
          />
        </div>

        {list && (
          // Under the box on a phone, under the whole row on a wider screen. Nothing in it is a Tab stop.
          <div className="basis-full sm:order-last">
            <ReceiptLookupList id={listId} items={list.items} active={list.active} stale={stale} onPick={send} />
          </div>
        )}

        <div className="w-24">
          <input
            ref={quantityInput}
            type="number"
            min="1"
            step="1"
            disabled={disabled}
            value={quantity}
            onChange={(e) => changeQuantity(e.target.value)}
            aria-invalid={quantityRefused || undefined}
            title={t("Admin.Receipts.quantity")}
            aria-label={t("Admin.Receipts.quantity")}
            className={`${FIELD} text-center`}
          />
        </div>

        {/* A seller types the invoice cost too, but never reads it back (S3). */}
        <div className="min-w-40 flex-1 sm:w-40 sm:flex-none">
          <input
            type="number"
            step="0.01"
            min="0"
            disabled={disabled}
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            placeholder={costLabel}
            aria-label={costLabel}
            className={`${FIELD} text-right font-mono`}
          />
        </div>

        <button
          type="submit"
          disabled={disabled || !text.trim()}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition inline-flex items-center gap-1.5 shrink-0"
        >
          <Plus size={16} />
          {t("Admin.Receipts.addLine")}
        </button>
      </form>

      <div role="status" className="text-xs text-muted-foreground">
        {status && <p className={searching && !list ? undefined : "sr-only"}>{status}</p>}
        {quantityRefused && <p className="text-destructive">{t("Admin.Receipts.qtyPositive")}</p>}
        {entries.pending > 0 && <p>{t("Admin.Receipts.adding").replace("{count}", String(entries.pending))}</p>}
        {grown && (
          <p className="text-foreground">
            {t("Admin.Receipts.lineGrew").replace("{from}", String(grown.from)).replace("{to}", String(grown.to)).replace("{name}", () => grown.name)}
            {grown.unitCost !== null && ` · ${formatAzn(grown.unitCost)}`}
          </p>
        )}
        {miss && (
          <p className="text-destructive">
            {miss.kind === "failed" ? t("Admin.Receipts.lookupFailed") : t("Admin.Receipts.barcodeNotFound").replace("{code}", () => miss.text)}
          </p>
        )}
      </div>

      {miss?.kind === "notFound" && canCreateProduct && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => openCreate(miss.text)}
          className="min-h-10 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-50 sm:min-h-8"
        >
          {t("Admin.Receipts.createProduct")}
        </button>
      )}

      <ReceiptEntryStatus
        failed={entries.failed}
        onRetry={entries.retry}
        onChoose={choose}
        onCreate={canCreateProduct ? (entry) => setCreating({ name: entry.name, quantity: entry.quantity, unitCost: entry.unitCost, failed: entry }) : undefined}
        onRemove={remove}
      />

      {creating && (
        <NewProductDialog
          entry={creating}
          onClose={() => setCreating(null)}
          onLeft={() => { if (!keepsKeyboardClosed()) input.current?.focus({ preventScroll: true }); }}
          onCreated={(product, count, cost) => {
            setCreating(null);
            if (creating.failed) entries.resolve(creating.failed, product, count, cost);
            else {
              entries.add(product, count, cost);
              startAgain();
            }
          }}
        />
      )}
    </div>
  );
}
