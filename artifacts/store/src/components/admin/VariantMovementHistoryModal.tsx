import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { History, ArrowUpRight, ArrowDownRight, Clock } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";

interface MovementRecord {
  id: string;
  variant_id: string;
  quantity_delta: number;
  reason: string;
  reference_type: string | null;
  reference_id: string | null;
  reference_label?: string | null;
  unit_cost: number | null;
  note: string | null;
  created_at: string;
  users: { id: string; full_name: string | null; role: string } | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatMovementNote(note: string | null, t: (key: string) => string): string | null {
  if (!note) return null;
  if (note === "Received from courier") return t("Admin.Variants.noteReceivedFromCourier");
  if (note === "Initial variant opening balance") return t("Admin.Variants.noteOpeningBalance");
  const ret = /^return:(.+)$/.exec(note.trim());
  if (ret) return t("Admin.Variants.noteReturnNumber").replace("{num}", ret[1]);
  return note;
}

export function formatMovementRef(m: Pick<MovementRecord, "reference_type" | "reference_id" | "reference_label">, t: (key: string) => string): string | null {
  const { reference_type: type, reference_id: id, reference_label: label } = m;
  if (label) {
    if (type === "goods_receipt_line" || type === "goods_receipt") return t("Admin.Variants.refReceipt").replace("{id}", label);
    if (type === "order") return t("Admin.Variants.refOrder").replace("{id}", label);
    if (type === "stocktake") return t("Admin.Variants.refStocktake").replace("{id}", label);
    if (type === "counter_sale") return t("Admin.Variants.refCounterSale").replace("{id}", label);
    return t("Admin.Variants.ref").replace("{id}", label);
  }
  if (!id) return null;
  if (type === "order") {
    return t("Admin.Variants.refOrder").replace("{id}", `#${id.slice(0, 8).toUpperCase()}`);
  }
  // Never show raw internal UUIDs when no human-readable document number is available.
  if (UUID_RE.test(id)) return null;
  return t("Admin.Variants.ref").replace("{id}", id);
}

const REASON_KEYS: Record<string, string> = {
  goods_receipt: "Admin.StockReasons.goods_receipt",
  online_sale: "Admin.StockReasons.online_sale",
  counter_sale: "Admin.StockReasons.counter_sale",
  customer_return: "Admin.StockReasons.customer_return",
  return_to_supplier: "Admin.StockReasons.return_to_supplier",
  damage_write_off: "Admin.StockReasons.damage_write_off",
  stocktake_correction: "Admin.StockReasons.stocktake_correction",
  manual_adjustment: "Admin.StockReasons.manual_adjustment",
  opening_balance: "Admin.StockReasons.opening_balance",
  assembly_consume: "Admin.StockReasons.assembly_consume",
  assembly_produce: "Admin.StockReasons.assembly_produce",
};

export function VariantMovementHistoryModal({
  variantId,
  variantLabel,
  onClose,
}: {
  variantId: string;
  variantLabel: string;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const PAGE_SIZE = 25;
  const [movements, setMovements] = useState<MovementRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = async (offset: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const res = await adminFetch(apiUrl(`/admin/variants/${variantId}/movements?limit=${PAGE_SIZE}&offset=${offset}`));
      if (!res.ok) throw new Error(t("Admin.Variants.loadHistoryFailed"));
      const json = await res.json();
      const pageRows: MovementRecord[] = json.movements || [];
      setMovements((prev) => (append ? [...prev, ...pageRows] : pageRows));
      setTotal(typeof json.total === "number" ? json.total : pageRows.length);
    } catch (err: any) {
      setError(err.message || t("Admin.Variants.loadMovementsFailed"));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadPage(0, false);
  }, [variantId]);

  return (
    <Dialog open onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="p-5 border-b border-border">
          <div className="flex items-center gap-2">
            <History className="text-brand" size={20} aria-hidden="true" />
            <div>
              <DialogTitle className="font-semibold text-lg">{t("Admin.Variants.ledgerTitle")}</DialogTitle>
              <p className="text-xs text-muted-foreground">{variantLabel}</p>
            </div>
          </div>
        </DialogHeader>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="text-sm text-muted-foreground py-8 text-center flex items-center justify-center gap-2">
              <Clock className="animate-spin" size={16} /> {t("Admin.Variants.loadingTrail")}
            </div>
          ) : error ? (
            <div className="p-4 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>
          ) : movements.length === 0 ? (
            <div className="text-sm text-muted-foreground py-8 text-center">{t("Admin.Variants.noMovements")}</div>
          ) : (
            <div className="space-y-3">
              {movements.map((m) => {
                const isPositive = Number(m.quantity_delta) > 0;
                const formattedDate = formatDateTime(m.created_at);
                const reasonLabel = REASON_KEYS[m.reason] ? t(REASON_KEYS[m.reason]) : m.reason;
                const actorName = m.users?.full_name || m.users?.role || t("Admin.Variants.system");
                const noteText = formatMovementNote(m.note, t);
                const refText = formatMovementRef(m, t);

                return (
                  <div key={m.id} className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border bg-background/50 hover:bg-muted/30 transition text-sm">
                    <div className="flex min-w-0 items-start gap-3 sm:items-center">
                      <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${isPositive ? "bg-emerald-500/10 text-emerald-500" : "bg-destructive/10 text-destructive"}`}>
                        {isPositive ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium text-foreground">{reasonLabel}</span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            {t("Admin.Variants.by").replace("{name}", actorName)}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                          <span className="whitespace-nowrap">{formattedDate}</span>
                          {noteText && <span className="break-words">• {noteText}</span>}
                          {refText && <span className="break-words">• {refText}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className={`font-semibold font-mono text-base ${isPositive ? "text-emerald-500" : "text-destructive"}`}>
                        {isPositive ? `+${m.quantity_delta}` : m.quantity_delta}
                      </span>
                    </div>
                  </div>
                );
              })}
              {movements.length < total && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadPage(movements.length, true)}
                    className="px-4 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted transition disabled:opacity-50"
                  >
                    {loadingMore ? t("Admin.Common.loading") : t("Admin.Variants.loadMore").replace("{shown}", String(movements.length)).replace("{total}", String(total))}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
