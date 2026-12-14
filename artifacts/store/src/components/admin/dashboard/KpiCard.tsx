import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { RollingNumber } from "./RollingNumber";

// ─── Helpers ──────────────────────────────────────────────────
export function deltaClass(pct: number | null) {
  if (pct === null) return "text-muted-foreground";
  if (pct > 0) return "text-success";
  if (pct < 0) return "text-destructive";
  return "text-muted-foreground";
}

export function DeltaIcon({ pct, inverted = false }: { pct: number | null; inverted?: boolean }) {
  if (pct === null || pct === 0) return <Minus size={12} aria-hidden="true" className="text-muted-foreground" />;
  const isGood = inverted ? pct < 0 : pct > 0;
  const Icon = pct > 0 ? ArrowUpRight : ArrowDownRight;
  return <Icon size={13} strokeWidth={2.2} aria-hidden="true" className={isGood ? "text-success" : "text-destructive"} />;
}

export function formatPct(pct: number | null): string {
  if (pct === null) return "—";
  if (!isFinite(pct)) return pct > 0 ? "+∞%" : "—";
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

export function computeDelta(current: number, prev: number): number | null {
  if (prev === 0) return null;
  return ((current - prev) / prev) * 100;
}

// ─── KPI tile ─────────────────────────────────────────────────
/**
 * A calm stat tile (design D): small grey label, a large ink number that rolls into place,
 * then the change against the period before. `accent` is kept for callers; D tiles are ink,
 * and only the change line carries green or red.
 */
export function KpiCard({
  label, value, sub, pct, invertDelta = false, delayMs = 0, size = "lg", className,
}: {
  label: string; value: string | number; sub?: string; accent: string; pct: number | null; invertDelta?: boolean;
  delayMs?: number; size?: "lg" | "sm"; className?: string;
}) {
  const { t } = useI18n();
  const tone = invertDelta && pct !== null ? deltaClass(-pct) : deltaClass(pct);
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5 py-4", className)}>
      <p className="truncate text-[13px] text-muted-foreground">{label}</p>
      <RollingNumber text={String(value)} delayMs={delayMs} className={cn("font-semibold tracking-[-0.02em] text-ink", size === "lg" ? "text-[26px] md:text-[28px]" : "text-xl")} />
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px]">
        <DeltaIcon pct={pct} inverted={invertDelta} />
        <span className={cn("font-medium tabular-nums", tone)}>{formatPct(pct)}</span>
        <span className="text-muted-foreground">{t("Admin.Dashboard.vsPrior")}</span>
      </div>
      {sub && <p className="truncate text-[13px] text-muted-foreground">{sub}</p>}
    </div>
  );
}
