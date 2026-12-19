/** The stored code "pcs" is shown in the reader's language; a unit the owner typed is shown as typed. */
export function unitLabel(t: (key: string) => string, unit: string | null | undefined): string {
  return !unit || unit === "pcs" ? t("Admin.Variants.unitPcs") : unit;
}
