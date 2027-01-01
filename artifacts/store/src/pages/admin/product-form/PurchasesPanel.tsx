import { Link } from "wouter";
import type { ProductPurchaseLine, ProductPurchaseReceipt, ProductPurchasesResponse } from "@workspace/api-client-react";
import { Panel } from "@/components/ui/panel";
import { Money } from "@/components/ui/money";
import { Skeleton } from "@/components/ui/skeleton";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { formatDate } from "@/lib/format-date";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import { useAdminQuery } from "@/lib/hooks/useAdminQuery";
import { unitLabel } from "@/lib/unit-label";
import { getStoreId } from "@/lib/store-context";
import { D_HINT, D_PANEL_HINT } from "@/lib/design/d-classes";

/** #939: the product's newest posted goods receipts. Costs come only when the server sees money.view. */
export function productPurchasesQuery(storeId: string, productId: string) {
  return {
    queryKey: ["admin", "product-purchases", storeId, productId] as const,
    queryFn: () => adminJson<ProductPurchasesResponse>(apiUrl(`/admin/products/${productId}/purchases`)),
  };
}

/** The landed cost shows only when it reads differently from the invoice cost, in whole qəpik as formatAzn rounds. */
export function landedDiffers(line: ProductPurchaseLine): boolean {
  return line.unit_cost != null && line.landed_unit_cost != null
    && Math.round(line.landed_unit_cost * 100) !== Math.round(line.unit_cost * 100);
}

/** The "Alış" panel on an existing product's page (shown with stock.view): supplier, receipt and its lines. */
export function PurchasesPanel({ productId }: { productId: string }) {
  const { t } = useI18n();
  const { data, isPending, isError } = useAdminQuery<ProductPurchasesResponse>(productPurchasesQuery(getStoreId(), productId)).query;
  const title = t("Admin.ProductPurchases.title");

  if (isPending) {
    return (
      <Panel tone="muted" title={title} data-testid="product-purchases">
        <Skeleton className="h-16 w-full rounded-xl" />
      </Panel>
    );
  }
  // An answer it cannot read (an older API, a proxy page) is a failed read too: the product page must keep working.
  if (isError || !data || !Array.isArray(data.items)) {
    return (
      <Panel tone="muted" title={title} data-testid="product-purchases">
        <p role="alert" className={D_PANEL_HINT}>{t("Admin.ProductPurchases.loadFailed")}</p>
      </Panel>
    );
  }

  const [latest, ...older] = data.items;
  if (!latest) {
    return (
      <Panel tone="muted" title={title} data-testid="product-purchases">
        <p className="text-sm text-ink">{t("Admin.ProductPurchases.empty")}</p>
        <OpeningCost min={data.opening_cost_min} max={data.opening_cost_max} />
      </Panel>
    );
  }

  return (
    <Panel tone="muted" title={title} data-testid="product-purchases">
      <p className={D_PANEL_HINT}>{t("Admin.ProductPurchases.latest")}</p>
      <ReceiptCard receipt={latest} highlight />
      {data.items.some((r) => r.lines.some(landedDiffers)) && <p className={D_HINT}>{t("Admin.ProductPurchases.landedHint")}</p>}
      {latest.cost_corrected_at && (
        <p className={D_HINT} data-testid="purchase-cost-corrected">
          {t("Admin.ProductPurchases.costCorrected").replace("{date}", formatDate(latest.cost_corrected_at))}
        </p>
      )}
      {older.length > 0 && (
        <>
          <p className={`${D_PANEL_HINT} mt-4`}>{t("Admin.ProductPurchases.older")}</p>
          <ul className="mt-2 space-y-2">
            {older.map((r) => <li key={r.receipt_id}><ReceiptCard receipt={r} /></li>)}
          </ul>
        </>
      )}
      {data.total > data.items.length && (
        <p className={D_HINT} data-testid="purchase-total">
          {t("Admin.ProductPurchases.total").replace("{count}", String(data.total))}
        </p>
      )}
    </Panel>
  );
}

function ReceiptCard({ receipt, highlight = false }: { receipt: ProductPurchaseReceipt; highlight?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={highlight ? "mt-2 rounded-xl border border-border bg-background p-3" : "rounded-xl bg-background/60 p-3"}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={receipt.supplier_name ? "min-w-0 truncate text-sm font-semibold text-ink" : "text-sm text-muted-foreground"}>
          {receipt.supplier_name ?? t("Admin.ProductPurchases.noSupplier")}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDate(receipt.received_at)}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <Link href={`/admin/receipts/${receipt.receipt_id}`} className="font-medium text-foreground underline underline-offset-2 hover:no-underline">
          {receipt.receipt_number}
        </Link>
        {receipt.reference_note && <span>{t("Admin.ProductPurchases.invoiceNo").replace("{no}", receipt.reference_note)}</span>}
      </div>
      <ul className="mt-2 space-y-1">
        {receipt.lines.map((l, i) => <LineRow key={`${l.variant_id}-${i}`} line={l} />)}
      </ul>
    </div>
  );
}

function LineRow({ line }: { line: ProductPurchaseLine }) {
  const { t } = useI18n();
  // A variant with no options (size, colour) is told apart by its code.
  const label = line.options.length > 0 ? line.options.join(" · ") : line.sku;
  return (
    <li className="flex items-baseline justify-between gap-2 text-sm">
      <span className="min-w-0 truncate">
        {label && <span className="text-muted-foreground">{label} · </span>}
        <span className="tabular-nums text-ink">{t("Admin.ProductPurchases.quantity").replace("{qty}", String(line.quantity)).replace("{unit}", unitLabel(t, line.unit_of_measure))}</span>
      </span>
      {line.unit_cost !== undefined && (
        <span className="shrink-0 text-right">
          <Money value={line.unit_cost} className="font-medium" />
          {landedDiffers(line) && (
            <span className="block text-xs text-muted-foreground">
              {t("Admin.ProductPurchases.landed").replace("{amount}", formatAzn(line.landed_unit_cost))}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

function OpeningCost({ min, max }: { min?: number | null; max?: number | null }) {
  const { t } = useI18n();
  if (min == null || max == null) return null;
  const text = min === max
    ? t("Admin.ProductPurchases.openingCost").replace("{amount}", formatAzn(min))
    : t("Admin.ProductPurchases.openingCostRange").replace("{min}", formatAzn(min)).replace("{max}", formatAzn(max));
  return <p className={D_HINT} data-testid="purchase-opening-cost">{text}</p>;
}
