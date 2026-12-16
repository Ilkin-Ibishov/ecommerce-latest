import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { Camera, Plus, ScanLine, X } from "lucide-react";
import type { LookupItem } from "./types";
import { useI18n } from "@/lib/i18n/context";
import { BarcodeScannerDialog } from "@/components/admin/BarcodeScannerDialog";
import { dButtonVariants } from "@/components/ui/button";

// One box for the scanner, a typed barcode and a typed name (M3 spec §7). A scanner is a
// keyboard that types fast and presses Enter, so the box keeps focus after every action.
export function LookupBox({ onResults, onBusyChange, disabled, resetSignal, canCreateProduct }: {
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
  const [miss, setMiss] = useState<{ key: "Admin.Counter.notFound" | "Admin.Counter.lookupFailed"; query: string; fromCamera: boolean } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (disabled || busy || scannerOpen) return;
    const active = document.activeElement;
    if (!active || active === document.body || active === input.current) input.current?.focus();
  }, [disabled, busy, scannerOpen]);

  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  useEffect(() => {
    if (disabled || scannerOpen) return;
    const returnFocus = () => {
      setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body) input.current?.focus();
      }, 0);
    };
    document.addEventListener("focusout", returnFocus);
    return () => document.removeEventListener("focusout", returnFocus);
  }, [disabled, scannerOpen]);

  useEffect(() => {
    if (resetSignal !== undefined) {
      setText("");
      setMiss(null);
      if (!disabled && !scannerOpen) input.current?.focus();
    }
  }, [resetSignal, disabled, scannerOpen]);

  const runLookup = async (rawQuery: string, fromCamera = false) => {
    const q = rawQuery.trim();
    if (!q) return;
    setInFlight((n) => n + 1);
    setMiss(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/counter/lookup?q=${encodeURIComponent(q)}`));
      if (!res.ok) {
        setMiss({ key: "Admin.Counter.lookupFailed", query: q, fromCamera }); // keep the text so the cashier can retry
        if (fromCamera) setScannerOpen(false);
        return;
      }
      const data = await res.json();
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

  const submit = async () => {
    await runLookup(text, false);
  };

  const handleClear = () => {
    setText("");
    setMiss(null);
    input.current?.focus();
  };

  return (
    <div>
      <div className="flex min-h-14 items-center gap-2 rounded-[12px] border-2 border-transparent bg-muted px-3 transition-colors duration-[220ms] focus-within:border-primary focus-within:bg-background sm:px-4">
        <ScanLine className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          value={text}
          disabled={disabled}
          onChange={(e) => { setText(e.target.value); setMiss(null); }}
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
            const next = e.relatedTarget;
            if (disabled || scannerOpen || next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement || next instanceof HTMLSelectElement) return;
            setTimeout(() => input.current?.focus(), 0);
          }}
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
      {miss && (
        <div role="status" className="d-fade mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>
            {t(miss.key)}
            {miss.key === "Admin.Counter.notFound" && miss.query ? ` (${miss.query})` : ""}
          </span>
          {miss.key === "Admin.Counter.notFound" && canCreateProduct && miss.query && (miss.fromCamera || (!/\s/.test(miss.query) && miss.query.length >= 4)) && (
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
