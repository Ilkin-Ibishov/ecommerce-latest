import { ProductVariantMatrixSection } from "./ProductVariantMatrixSection";
import { buildVariantMatrix, type MatrixOptionDraft } from "./variant-matrix";
import type { ProductFormState } from "./useProductFormState";

export function NewProductMatrix({ form }: { form: ProductFormState }) {
  const {
    matrixEnabled, setMatrixEnabled, matrixOptions, setMatrixOptions, matrixRows, setMatrixRows, matrixTruncated,
    setMatrixTruncated, matrixError, setMatrixError, priceInput, costInput, costIsFree,
  } = form;

  // H-6: compute matrix rows directly in event handlers (no stale-closure useEffect).
  const rebuildMatrix = (nextOptions: MatrixOptionDraft[]) => {
    setMatrixOptions(nextOptions);
    setMatrixError(undefined);
    setMatrixRows((prev) => {
      const { rows, truncated } = buildVariantMatrix(nextOptions, prev, {
        price: priceInput.trim(),
        cost: costInput.trim(),
        costIsFree,
      });
      setMatrixTruncated(truncated);
      return rows;
    });
  };

  const handleMatrixToggle = (on: boolean) => {
    setMatrixEnabled(on);
    setMatrixError(undefined);
    if (on) {
      rebuildMatrix(matrixOptions);
    }
  };

  return (
    <ProductVariantMatrixSection
      enabled={matrixEnabled}
      onToggle={handleMatrixToggle}
      options={matrixOptions}
      onOptionsChange={rebuildMatrix}
      rows={matrixRows}
      onRowsChange={(next) => { setMatrixRows(next); setMatrixError(undefined); }}
      truncated={matrixTruncated}
      defaultPrice={priceInput}
      defaultCost={costInput}
      defaultCostIsFree={costIsFree}
      error={matrixError}
    />
  );
}
