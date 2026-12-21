import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "wouter";
import { ArrowLeft, Barcode, Check, MapPin, Plus, Minus, AlertCircle } from "lucide-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { StocktakeRecentLines } from "@/components/admin/StocktakeRecentLines";
import { StocktakeTypoModal } from "@/components/admin/StocktakeTypoModal";
import { BarcodeVariantPicker } from "@/components/admin/BarcodeVariantPicker";
import { scanBarcode } from "@/lib/barcode-scan";
import type { BarcodeScanMatch } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
/** What is being counted: from a scan match, or from a line being recounted. */
const LOCATIONS = ["shelf_a", "shelf_b", "store_room", "front"] as const; // neutral values stored as location_note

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
  const { t } = useI18n();
  const tRef = useRef(t); // keeps callbacks stable across provider re-renders
  tRef.current = t;
  const { can } = useAdminRole();
  // #541: stock.adjust sees and edits every counter's lines; stock.manage only its own (§4.3).
  const adjusts = can("stock.adjust");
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
  const [currentLocation, setCurrentLocation] = useState<string | null>(null);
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
      setLoadError(err instanceof Error ? err.message : tRef.current("Admin.Stocktakes.loadFailed"));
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
      if (matches.length === 1 && !matches[0].byName) {
        pickMatch(matches[0]);
        setBarcodeInput("");
      } else if (matches.length > 0) {
        setCandidates({ code, matches });
        setBarcodeInput("");
      } else {
        setErrorMsg(t("Admin.Stocktakes.itemNotFound").replace("{code}", code));
      }
    } catch {
      setErrorMsg(t("Admin.Receipts.lookupFailed"));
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
      setErrorMsg(t("Admin.Stocktakes.invalidCount"));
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
          location_note: currentLocation ?? undefined,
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
          setErrorMsg(delErr instanceof Error ? delErr.message : t("Admin.Stocktakes.removeFailed"));
        }
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Stocktakes.saveLineFailed"));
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
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Stocktakes.typoFailed"));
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
    setCurrentLocation(line.location_note);
    setErrorMsg(null);
  };

  const visibleLines =
    !adjusts && currentUserId ? lines.filter((l) => l.counter_id === currentUserId) : lines;

  if (loading) return <div className="p-8 text-center text-muted-foreground">{t("Admin.Stocktakes.loadingCounter")}</div>;

  if (loadError || !stocktake) {
    return (
      <div className="max-w-md mx-auto space-y-4 py-8 px-2">
        <Link href="/admin/stocktakes" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft size={14} /> {t("Admin.Stocktakes.backToList")}
        </Link>
        <div
          role="alert"
          aria-live="polite"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap"
        >
          <span className="text-sm font-medium">{loadError || t("Admin.Stocktakes.notFound")}</span>
          <button
            type="button"
            onClick={() => void fetchStocktake()}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-4 pb-12 px-2">
      <div className="flex items-center justify-between border-b border-border pb-3 pt-1">
        <Link href="/admin/stocktakes" aria-label={t("Admin.Stocktakes.backToList")} className="p-2 -ml-2 text-muted-foreground hover:text-foreground">
          <ArrowLeft size={22} aria-hidden="true" />
        </Link>
        <div className="text-center flex-1">
          <h1 className="text-base font-bold text-foreground leading-tight truncate">{stocktake.title}</h1>
          <p className="text-xs text-muted-foreground font-mono">{stocktake.stocktake_number}</p>
        </div>
        <div className="px-2.5 py-1 rounded-full bg-secondary text-foreground font-bold text-xs">{t("Admin.Stocktakes.scansCount").replace("{count}", String(visibleLines.length))}</div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-3 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <MapPin size={16} className="text-muted-foreground" />
          <span>{t("Admin.Stocktakes.location")}</span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto">
          {LOCATIONS.map((loc) => (
            <button
              key={loc}
              type="button"
              aria-pressed={currentLocation === loc}
              onClick={() => setCurrentLocation((cur) => (cur === loc ? null : loc))}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                currentLocation === loc ? "bg-primary text-primary-foreground font-semibold" : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
            >
              {t(`Admin.Stocktakes.loc_${loc}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm space-y-3">
        <form onSubmit={handleScan} className="flex gap-2">
          <div className="relative flex-1">
            <Barcode size={18} className="absolute left-3 top-3 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              autoFocus
              aria-label={t("Admin.Stocktakes.scanAria")}
              placeholder={t("Admin.Stocktakes.scanPlaceholder")}
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-input bg-background font-mono focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <button type="submit" disabled={searching} className={dButtonVariants()}>
            {searching ? "…" : t("Admin.Stocktakes.find")}
          </button>
        </form>

        {errorMsg && <div className="p-2.5 text-xs text-destructive bg-destructive/10 rounded-lg flex items-center gap-2"><AlertCircle size={14} /><span>{errorMsg}</span></div>}

        {activeVariant && (
          <div className="pt-2 border-t border-border space-y-3 animate-in fade-in">
            <div className="bg-muted/40 p-3 rounded-lg flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-foreground">{activeVariant.product_title}</div>
                <div className="text-xs font-mono text-muted-foreground">{t("Admin.Stocktakes.skuLabel").replace("{sku}", activeVariant.sku)}</div>
                {recountingLine && (
                  <div className="text-[11px] text-warning mt-1">
                    {t("Admin.Stocktakes.recounting").replace("{qty}", String(recountingLine.counted_quantity))}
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
                  {t("Admin.Common.cancel")}
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-muted-foreground uppercase">{t("Admin.Stocktakes.countLabel")}</span>
              <div className="flex items-center gap-2">
                <button type="button" aria-label={t("Admin.Stocktakes.decreaseQty")} onClick={() => setCountedQty(String(Math.max(0, (parseFloat(countedQty) || 0) - 1)))} className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center font-bold active:scale-95"><Minus size={16} aria-hidden="true" /></button>
                <input type="number" min="0" step="1" aria-label={t("Admin.Stocktakes.countedQuantity")} value={countedQty} onChange={(e) => setCountedQty(e.target.value)} className="w-20 py-2 text-center text-lg font-bold rounded-lg border border-input bg-background" />
                <button type="button" aria-label={t("Admin.Stocktakes.increaseQty")} onClick={() => setCountedQty(String((parseFloat(countedQty) || 0) + 1))} className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center font-bold active:scale-95"><Plus size={16} aria-hidden="true" /></button>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveCount}
              className={cn(dButtonVariants(), "w-full")}
            >
              <Check size={18} /> {saving ? t("Admin.Common.saving") : t("Admin.Stocktakes.saveCount").replace("{qty}", countedQty)}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2 pt-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">{t("Admin.Stocktakes.recentCounts")}</h2>
        <StocktakeRecentLines
          lines={visibleLines}
          currentUserId={currentUserId}
          editsAll={adjusts}
          onFixTypo={(l) => { setEditingLine(l); setEditQty(String(l.counted_quantity)); }}
          onRecount={handleRecount}
        />
      </div>

      {adjusts && stocktake.status === "draft" && (
        <Link href={`/admin/stocktakes/${id}/review`} className={cn(dButtonVariants({ variant: "outline" }), "w-full")}>
          {t("Admin.Stocktakes.reviewAction")}
        </Link>
      )}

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
          hideStock
          onSelect={pickMatch}
          onCancel={() => setCandidates(null)}
        />
      )}
    </div>
  );
}
