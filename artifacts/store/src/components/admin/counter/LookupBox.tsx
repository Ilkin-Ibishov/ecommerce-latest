import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { Camera, Loader2, Plus, ScanLine, X } from "lucide-react";
import { LookupItemList } from "./LookupItemList";
import type { LookupItem } from "./types";
import { useI18n } from "@/lib/i18n/context";
import { BarcodeScannerDialog } from "@/components/admin/BarcodeScannerDialog";
import { dButtonVariants } from "@/components/ui/button";

// One box for the scanner, a typed barcode and a typed name (M3 spec §7). A scanner is a
// keyboard that types fast and presses Enter, so the box keeps focus after every action.
// Typing alone lists matches under the box (a phone keyboard may have no Enter); only a tap
// on a match, or Enter, hands anything to the page.
export interface LookupBoxHandle {
  /** A tap on a favourite (#578): the same answer as a scan, asked by product id. */
  lookupProduct: (productId: string) => void;
  focus: () => void;
}

// The text travels in the body: the browser asks the API's permission (CORS) once per address, so with the text in the
// address it would ask again before every search.
const askLookup = (query: { q: string } | { product_id: string }) =>
  adminFetch(apiUrl("/admin/counter/lookup"), { method: "POST", body: JSON.stringify(query) });

/**
 * A phone or a tablet: the finger is the main pointer. Pulling focus back to the box there opens the on-screen
 * keyboard and throws the page to the top, so the box keeps focus only where a mouse or a till keyboard is used.
 */
const isTouchFirst = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

const isTextTarget = (el: Element | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
  || (el instanceof HTMLElement && el.isContentEditable);

export function LookupBox({ ref, onResults, onBusyChange, disabled, resetSignal, canCreateProduct }: {
  ref?: Ref<LookupBoxHandle>;
  onResults: (items: LookupItem[]) => void;
  // Told whether any lookup is in flight, so the till can hold Complete until a scan lands.
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  resetSignal?: string | number;
  canCreateProduct?: boolean;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  // A count, not a flag: a scanner can send the next code before the last lookup returns.
  const [inFlight, setInFlight] = useState(0);
  const busy = inFlight > 0;
  // A failed request (401/429/500, network) is not "no such product": keep the two apart.
  const [miss, setMiss] = useState<{ key: "Admin.Counter.notFound" | "Admin.Counter.lookupFailed"; query: string; fromCamera: boolean; typing?: true } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const lastReset = useRef(resetSignal);
  const [suggestions, setSuggestions] = useState<LookupItem[]>([]);
  // From the second typed letter until the answer to the newest text: the list below still belongs to the older text.
  const [typing, setTyping] = useState(false);
  const searching = typing || busy;
  const suggestTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const suggestSeq = useRef(0); // an answer to an older text is dropped

  const cancelSuggest = () => {
    clearTimeout(suggestTimer.current);
    suggestSeq.current++;
    setTyping(false);
    setSuggestions([]);
  };
  useEffect(() => () => clearTimeout(suggestTimer.current), []);

  // Takes focus back without moving the page: the seller may be at the payment block far below the box.
  const refocus = () => {
    if (!isTouchFirst()) input.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (disabled || busy || scannerOpen) return;
    const active = document.activeElement;
    if (!active || active === document.body || active === input.current) refocus();
  }, [disabled, busy, scannerOpen]);

  // On a phone the box does not hold focus, so the first key of a wireless scanner brings it back in time to catch
  // the whole code. A key typed in another field, or in an open dialog, is left alone.
  useEffect(() => {
    if (disabled || scannerOpen || !isTouchFirst()) return;
    const catchScan = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === " ") return;
      const active = document.activeElement;
      if (isTextTarget(active) || active?.closest('dialog, [role="dialog"], [role="alertdialog"]')) return;
      input.current?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", catchScan);
    return () => document.removeEventListener("keydown", catchScan);
  }, [disabled, scannerOpen]);

  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  useEffect(() => {
    if (disabled || scannerOpen) return;
    const returnFocus = () => {
      setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body) refocus();
      }, 0);
    };
    document.addEventListener("focusout", returnFocus);
    return () => document.removeEventListener("focusout", returnFocus);
  }, [disabled, scannerOpen]);

  useEffect(() => {
    if (resetSignal !== undefined) {
      setText("");
      setMiss(null);
      cancelSuggest();
      // Only a finished sale brings the box back into view; closing a dialog leaves the page where it was.
      if (lastReset.current !== resetSignal) box.current?.scrollIntoView?.({ block: "nearest" });
      lastReset.current = resetSignal;
      if (!disabled && !scannerOpen) refocus();
    }
  }, [resetSignal, disabled, scannerOpen]);

  const suggest = (rawQuery: string) => {
    clearTimeout(suggestTimer.current);
    const seq = ++suggestSeq.current;
    const q = rawQuery.trim();
    setTyping(q.length >= 2);
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    suggestTimer.current = setTimeout(async () => {
      let items: LookupItem[] | null = null;
      try {
        const res = await askLookup({ q });
        if (res.ok) items = (await res.json()).items;
      } catch {
        // items stays null: shown as a failed lookup below
      }
      if (seq !== suggestSeq.current) return;
      setTyping(false);
      setSuggestions(items ?? []);
      if (!items?.length) setMiss({ key: items ? "Admin.Counter.notFound" : "Admin.Counter.lookupFailed", query: q, fromCamera: false, typing: true });
    }, 200);
  };

  const pickSuggestion = (item: LookupItem) => {
    handleClear();
    onResults([item]);
  };

  const runLookup = async (rawQuery: string, fromCamera = false) => {
    const q = rawQuery.trim();
    if (!q) return;
    cancelSuggest();
    setInFlight((n) => n + 1);
    setMiss(null);
    try {
      const res = await askLookup({ q });
      if (!res.ok) {
        setMiss({ key: "Admin.Counter.lookupFailed", query: q, fromCamera }); // keep the text so the cashier can retry
        if (fromCamera) setScannerOpen(false);
        return;
      }
      const data = await res.json();
      cancelSuggest();
      if (data.items.length === 0) {
        setText(q);
        setMiss({ key: "Admin.Counter.notFound", query: q, fromCamera }); // keep the text so the cashier can correct or create it
        if (fromCamera) setScannerOpen(false);
      } else {
        setText("");
        onResults(data.items);
      }
    } catch {
      setMiss({ key: "Admin.Counter.lookupFailed", query: q, fromCamera });
      if (fromCamera) setScannerOpen(false);
    } finally {
      setInFlight((n) => n - 1);
    }
  };

  // The box is cleared before the request, never after it: a barcode scanned while the answer is on its way stays.
  const lookupProduct = async (productId: string) => {
    cancelSuggest();
    setText("");
    setMiss(null);
    if (document.activeElement !== input.current) refocus();
    setInFlight((n) => n + 1);
    try {
      const res = await askLookup({ product_id: productId });
      const items: LookupItem[] | null = res.ok ? (await res.json()).items : null;
      if (items?.length) onResults(items);
      else setMiss({ key: items ? "Admin.Counter.notFound" : "Admin.Counter.lookupFailed", query: "", fromCamera: false });
    } catch {
      setMiss({ key: "Admin.Counter.lookupFailed", query: "", fromCamera: false });
    } finally {
      setInFlight((n) => n - 1);
    }
  };
  useImperativeHandle(ref, () => ({ lookupProduct: (id) => void lookupProduct(id), focus: refocus }));

  const submit = async () => {
    await runLookup(text, false);
  };

  const handleClear = () => {
    cancelSuggest();
    setText("");
    setMiss(null);
    input.current?.focus();
  };

  return (
    <div ref={box} className="scroll-mt-20">
      <div className="flex min-h-14 items-center gap-2 rounded-[12px] border-2 border-transparent bg-muted px-3 transition-colors duration-[220ms] focus-within:border-primary focus-within:bg-background sm:px-4">
        {searching
          ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" aria-hidden />
          : <ScanLine className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
        <input
          ref={input}
          value={text}
          disabled={disabled}
          onChange={(e) => { setText(e.target.value); setMiss(null); suggest(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              handleClear();
            }
          }}
          onBlur={(e) => {
            if (disabled || scannerOpen || isTextTarget(e.relatedTarget)) return;
            // A quick tap ends before this runs, and it may have opened a field: that field keeps the focus.
            setTimeout(() => { if (!isTextTarget(document.activeElement)) refocus(); }, 0);
          }}
          enterKeyHint="search"
          placeholder={t("Admin.Counter.lookupPlaceholder")}
          aria-label={t("Admin.Counter.lookupAriaLabel")}
          className="min-w-0 flex-1 bg-transparent py-3 text-base text-ink outline-none placeholder:text-muted-foreground md:text-lg"
          autoComplete="off"
        />
        {text && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-ink"
            aria-label={t("Admin.Counter.clearSearch")}
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => setScannerOpen(true)}
          className={dButtonVariants({ variant: "outline", size: "sm" })}
          aria-label={t("Admin.Barcode.scanButton")}
        >
          <Camera className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">{t("Admin.Barcode.scanButton")}</span>
        </button>
      </div>
      {/* With an older list on the screen the words are for a screen reader only, so the list does not jump. */}
      {searching && (
        <p role="status" className={typing && !busy && suggestions.length > 0 ? "sr-only" : "mt-2 text-sm text-muted-foreground"}>
          {t("Admin.Counter.searching")}
        </p>
      )}
      {/* Hidden while an Enter lookup is in flight: its answer adds the product, so a tap too would add it twice. */}
      {!disabled && !busy && suggestions.length > 0 && (
        // preventDefault keeps focus in the box, so a phone's keyboard does not close and reopen on a tap.
        <div
          role="region"
          aria-label={t("Admin.Counter.lookupAriaLabel")}
          onMouseDown={(e) => e.preventDefault()}
          className="d-fade mt-2 max-h-80 overflow-y-auto overscroll-contain rounded-[12px] border border-border bg-card p-2"
        >
          {/* The older text's matches stay in view, but a tap must not add what the cashier no longer looks for. */}
          <div inert={typing} className={typing ? "opacity-50" : undefined}>
            <LookupItemList items={suggestions} onPick={pickSuggestion} />
          </div>
        </div>
      )}
      {miss && (
        <div role="status" className="d-fade mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>
            {t(miss.key)}
            {miss.key === "Admin.Counter.notFound" && miss.query ? ` (${miss.query})` : ""}
          </span>
          {miss.key === "Admin.Counter.notFound" && canCreateProduct && miss.query && !miss.typing && (miss.fromCamera || (!/\s/.test(miss.query) && miss.query.length >= 4)) && (
            <Link
              href={`/admin/products/new?barcode=${encodeURIComponent(miss.query)}`}
              className={dButtonVariants({ variant: "outline", size: "sm" })}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t("Admin.Barcode.createWithBarcode")}
            </Link>
          )}
        </div>
      )}
      <BarcodeScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        allowContinuous
        onDetected={(code) => {
          void runLookup(code, true);
        }}
      />
    </div>
  );
}
