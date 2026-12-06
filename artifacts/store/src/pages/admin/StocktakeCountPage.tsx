import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "wouter";
import { ArrowLeft, Barcode, Check, MapPin, Plus, Minus, AlertCircle } from "lucide-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { createClient } from "@/lib/supabase/client";
import { StocktakeRecentLines } from "@/components/admin/StocktakeRecentLines";
import { StocktakeTypoModal } from "@/components/admin/StocktakeTypoModal";
import { BarcodeVariantPicker } from "@/components/admin/BarcodeVariantPicker";
import { scanBarcode } from "@/lib/barcode-scan";
import type { BarcodeScanMatch } from "@workspace/api-client-react";

/** What is being counted: from a scan match, or from a line being recounted. */
type CountTarget = { variant_id: string; sku: string; product_title: string };

interface StocktakeHeader {
  id: string;
  stocktake_number: string;
  title: string;
  status: "draft" | "posted" | "cancelled";
}

interface StocktakeCountLine {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counted_quantity: number;
  location_note: string | null;
  sku: string | null;
  product_title: string | null;
  counter_name: string | null;
  created_at: string;
  updated_at: string;
}

interface StocktakeCountPageProps {
  id: string;
}

export default function StocktakeCountPage({ id }: StocktakeCountPageProps) {
  const { isAdmin } = useAdminRole();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [stocktake, setStocktake] = useState<StocktakeHeader | null>(null);
  const [lines, setLines] = useState<StocktakeCountLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Scanner state
  const [barcodeInput, setBarcodeInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeVariant, setActiveVariant] = useState<CountTarget | null>(null);
  const [recountingLine, setRecountingLine] = useState<StocktakeCountLine | null>(null);
  const [candidates, setCandidates] = useState<{ code: string; matches: BarcodeScanMatch[] } | null>(null);
  const [countedQty, setCountedQty] = useState("1");
  const [currentLocation, setCurrentLocation] = useState("Shelf A");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Typo edit modal state (R1)
  const [editingLine, setEditingLine] = useState<StocktakeCountLine | null>(null);
  const [editQty, setEditQty] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;
    try {
      const supabase = createClient();
      supabase?.auth
        ?.getUser?.()
        .then(({ data }) => {
          if (active) setCurrentUserId(data?.user?.id ?? null);
        })
        .catch(() => {
          if (active) setCurrentUserId(null);
        });
    } catch {
      setCurrentUserId(null);
    }
    return () => {
      active = false;
    };
  }, []);

  const fetchStocktake = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await adminJson<{ stocktake: StocktakeHeader; lines: StocktakeCountLine[] }>(
        apiUrl(`/admin/stocktakes/${id}?mine=1`),
      );
      setStocktake(data.stocktake);
      setLines(data.lines ?? []);
    } catch (err: unknown) {
      setStocktake(null);
      setLoadError(err instanceof Error ? err.message : "Failed to load stocktake");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchStocktake();
  }, [fetchStocktake]);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setSearching(true);
    setErrorMsg(null);
    try {
      const matches = await scanBarcode(code);
      if (matches.length === 1) {
        pickMatch(matches[0]);
        setBarcodeInput("");
      } else if (matches.length > 1) {
        setCandidates({ code, matches });
        setBarcodeInput("");
      } else {
        setErrorMsg(`Item "${code}" not found in catalog`);
      }
    } catch {
      setErrorMsg(`Barcode "${code}" not recognized`);
    } finally {
      setSearching(false);
    }
  };

  const pickMatch = (match: BarcodeScanMatch) => {
    setRecountingLine(null);
    setActiveVariant({ variant_id: match.variant.id, sku: match.variant.sku ?? "", product_title: match.product.title });
    setCountedQty(String(match.variant.pack_quantity || 1));
    setCandidates(null);
  };

  const handleSaveCount = async () => {
    if (!activeVariant || savingRef.current) return;
    const qty = parseFloat(countedQty);
    if (isNaN(qty) || qty < 0) {
      setErrorMsg("Please enter a valid count quantity");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setErrorMsg(null);
    const pendingRecount = recountingLine;

    try {
      const newLine = await adminJson<StocktakeCountLine>(apiUrl(`/admin/stocktakes/${id}/lines`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variant_id: activeVariant.variant_id,
          counted_quantity: qty,
          location_note: currentLocation,
        }),
      });

      setLines((prev) => [newLine, ...prev]);
      setActiveVariant(null);
      setCountedQty("1");
      setRecountingLine(null);
      setErrorMsg(null);
      inputRef.current?.focus();

      if (pendingRecount) {
        try {
          await adminJson<{ success: boolean }>(
            apiUrl(`/admin/stocktakes/${id}/lines/${pendingRecount.id}`),
            { method: "DELETE" },
          );
          setLines((prev) => prev.filter((l) => l.id !== pendingRecount.id));
        } catch (delErr: unknown) {
          setErrorMsg(delErr instanceof Error ? delErr.message : "Failed to remove previous count line");
        }
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save count line");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // R1: Fix Typo (keeps original snapshot)
  const handleSaveTypoFix = async () => {
    if (!editingLine) return;
    const qty = parseFloat(editQty);
    if (isNaN(qty) || qty < 0) return;
    try {
      const updated = await adminJson<{ counted_quantity: number }>(
        apiUrl(`/admin/stocktakes/${id}/lines/${editingLine.id}`),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ counted_quantity: qty }),
        },
      );
      setLines((prev) => prev.map((l) => (l.id === editingLine.id ? { ...l, counted_quantity: updated.counted_quantity } : l)));
      setEditingLine(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update typo");
    }
  };

  // R1: Recount Shelf (keeps existing line intact until new count is saved)
  const handleRecount = (line: StocktakeCountLine) => {
    setRecountingLine(line);
    setActiveVariant({
      variant_id: line.variant_id,
      sku: line.sku ?? "",
      product_title: line.product_title ?? "",
    });
    setCountedQty(String(line.counted_quantity));
    if (line.location_note) setCurrentLocation(line.location_note);
    setErrorMsg(null);
  };

  const visibleLines =
    !isAdmin && currentUserId ? lines.filter((l) => l.counter_id === currentUserId) : lines;

  if (loading) return <div className="p-8 text-center text-muted-foreground">Loading counter…</div>;

  if (loadError || !stocktake) {
    return (
      <div className="max-w-md mx-auto space-y-4 py-8 px-2">
        <Link href="/admin/stocktakes" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft size={14} /> Back to stocktakes
        </Link>
        <div
          role="alert"
          aria-live="polite"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap"
        >
          <span className="text-sm font-medium">{loadError || "Stocktake not found"}</span>
          <button
            type="button"
            onClick={() => void fetchStocktake()}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-4 pb-12 px-2">
      <div className="flex items-center justify-between border-b border-border pb-3 pt-1">
        <Link href="/admin/stocktakes" aria-label="Back to stocktakes" className="p-2 -ml-2 text-muted-foreground hover:text-foreground">
          <ArrowLeft size={22} aria-hidden="true" />
        </Link>
        <div className="text-center flex-1">
          <h1 className="text-base font-bold text-foreground leading-tight truncate">{stocktake.title}</h1>
          <p className="text-xs text-muted-foreground font-mono">{stocktake.stocktake_number}</p>
        </div>
        <div className="px-2.5 py-1 rounded-full bg-primary/10 text-primary font-bold text-xs">{visibleLines.length} scans</div>
      </div>

      <div className="bg-card border border-border rounded-xl p-3 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <MapPin size={16} className="text-primary" />
          <span>Location:</span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto">
          {["Shelf A", "Shelf B", "Store Room", "Front"].map((loc) => (
            <button
              key={loc}
              type="button"
              onClick={() => setCurrentLocation(loc)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                currentLocation === loc ? "bg-primary text-primary-foreground font-semibold" : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
            >
              {loc}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
        <form onSubmit={handleScan} className="flex gap-2">
          <div className="relative flex-1">
            <Barcode size={18} className="absolute left-3 top-3 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              autoFocus
              aria-label="Scan barcode or type SKU"
              placeholder="Scan barcode or type SKU…"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-input bg-background font-mono focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <button type="submit" disabled={searching} className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90">
            {searching ? "…" : "Find"}
          </button>
        </form>

        {errorMsg && <div className="p-2.5 text-xs text-destructive bg-destructive/10 rounded-lg flex items-center gap-2"><AlertCircle size={14} /><span>{errorMsg}</span></div>}

        {activeVariant && (
          <div className="pt-2 border-t border-border space-y-3 animate-in fade-in">
            <div className="bg-muted/40 p-3 rounded-lg flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-foreground">{activeVariant.product_title}</div>
                <div className="text-xs font-mono text-muted-foreground">SKU: {activeVariant.sku}</div>
                {recountingLine && (
                  <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                    Recounting (previous: {recountingLine.counted_quantity})
                  </div>
                )}
              </div>
              {recountingLine && (
                <button
                  type="button"
                  onClick={() => {
                    setRecountingLine(null);
                    setActiveVariant(null);
                    setCountedQty("1");
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-muted-foreground uppercase">Count:</span>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Decrease quantity" onClick={() => setCountedQty(String(Math.max(0, (parseFloat(countedQty) || 0) - 1)))} className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center font-bold active:scale-95"><Minus size={16} aria-hidden="true" /></button>
                <input type="number" min="0" step="any" aria-label="Counted quantity" value={countedQty} onChange={(e) => setCountedQty(e.target.value)} className="w-20 py-2 text-center text-lg font-bold rounded-lg border border-input bg-background" />
                <button type="button" aria-label="Increase quantity" onClick={() => setCountedQty(String((parseFloat(countedQty) || 0) + 1))} className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center font-bold active:scale-95"><Plus size={16} aria-hidden="true" /></button>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveCount}
              className="w-full py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-base hover:opacity-90 disabled:opacity-50 shadow-md flex items-center justify-center gap-2 active:scale-98"
            >
              <Check size={18} /> {saving ? "Saving…" : `Save Count (${countedQty})`}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2 pt-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">Your Recent Counts</h2>
        <StocktakeRecentLines
          lines={visibleLines}
          currentUserId={currentUserId}
          isAdmin={isAdmin}
          onFixTypo={(l) => { setEditingLine(l); setEditQty(String(l.counted_quantity)); }}
          onRecount={handleRecount}
        />
      </div>

      <StocktakeTypoModal
        open={Boolean(editingLine)}
        editQty={editQty}
        onQtyChange={setEditQty}
        onCancel={() => setEditingLine(null)}
        onSave={handleSaveTypoFix}
      />

      {candidates && (
        <BarcodeVariantPicker
          barcode={candidates.code}
          matches={candidates.matches}
          onSelect={pickMatch}
          onCancel={() => setCandidates(null)}
        />
      )}
    </div>
  );
}
