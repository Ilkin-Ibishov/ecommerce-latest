import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { formatAzn } from "@/lib/format-money";
import { checkNewProduct, newProductBody, newProductForm, newProductProblem, type NewProductErrors, type NewProductForm } from "@/lib/new-product";
import { selectCategoryOptions } from "@/lib/queries/admin-reads";
import { isAboveSalePrice } from "@/lib/receipt-review";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
import { D_LABEL } from "@/lib/design/d-classes";
import { categoryOptionTitle, orderCategoryOptions, type CategoryOption } from "@/pages/admin/product-form/category-options";
import { FORM_COPY, MAX_PRICE } from "@/pages/admin/product-form/constants";
import { DecimalField, F } from "@/pages/admin/product-form/fields";
import type { EntryProduct } from "./types";

interface Props {
  /** What was not found, with the numbers typed beside it. */
  entry: { name: string; quantity: number; unitCost: number | undefined };
  onClose: () => void;
  /** The window is gone and the focus is free. */
  onLeft: () => void;
  onCreated: (product: EntryProduct, quantity: number, unitCost: number) => void;
}

type VariantRow = { id: string; sku: string | null; price: number | string; is_default?: boolean };

/** Creates a product without leaving the receipt: only what a sale and this line need. The rest is on its own page. */
export function NewProductDialog({ entry, onClose, onLeft, onCreated }: Props) {
  const { t, locale } = useI18n();
  const copy = FORM_COPY[locale as keyof typeof FORM_COPY] ?? FORM_COPY.en;
  const id = useId();
  const [form, setForm] = useState(() => newProductForm(entry));
  const [errors, setErrors] = useState<NewProductErrors>({});
  const [barcodeTaken, setBarcodeTaken] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<CategoryOption[] | "failed" | null>(null);
  /** Set once the product exists: when only the read after it failed, the next press must not create another. */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let current = true;
    void (async () => {
      const { data, error } = await selectCategoryOptions(createClient());
      if (!current) return;
      if (error) return setCategories("failed");
      const options = orderCategoryOptions(data ?? []);
      setCategories(options);
      if (options.length === 1) setForm((f) => ({ ...f, categoryId: f.categoryId || options[0]!.id }));
    })().catch(() => { if (current) setCategories("failed"); });
    return () => { current = false; };
  }, []);

  const change = (changes: Partial<NewProductForm>, field?: keyof NewProductErrors) => {
    setForm((f) => ({ ...f, ...changes }));
    if (field) setErrors((e) => ({ ...e, [field]: undefined }));
    setProblem(null);
  };

  const tooHigh = t("Admin.ProductForm.priceTooHigh").replace("{max}", formatAzn(MAX_PRICE));
  const text: Record<keyof NewProductErrors, string | undefined> = {
    title: errors.title && t("Admin.Receipts.nameRequired"),
    category: errors.category && t("Admin.ProductForm.categoryRequired"),
    price: errors.price && (errors.price === "tooHigh" ? tooHigh : t("Admin.ProductForm.invalidPrice")),
    cost: errors.cost && (errors.cost === "tooHigh" ? tooHigh : errors.cost === "needsTick" ? copy.costFreeTickRequired : t("Admin.Receipts.costNonNegative")),
    quantity: errors.quantity && t("Admin.Receipts.qtyPositive"),
  };
  const cost = form.cost.trim() === "" ? null : Number(form.cost);
  const price = Number(form.price);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    const found = checkNewProduct(form);
    setErrors(found);
    setProblem(null);
    const first = (["title", "category", "price", "cost", "quantity"] as const).find((k) => found[k]);
    if (first) {
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    busy.current = true;
    setSaving(true);
    let productId = createdId;
    try {
      const body = newProductBody(form);
      if (!productId) {
        productId = (await adminJson<{ id: string }>(apiUrl("/admin/products"), { method: "POST", body: JSON.stringify(body) })).id;
        setCreatedId(productId);
      }
      const { variants } = await adminJson<{ variants: VariantRow[] }>(apiUrl(`/admin/products/${productId}/variants`));
      const variant = variants.find((v) => v.is_default) ?? variants[0];
      if (!variant) throw new Error("no variant");
      onCreated(
        { variant_id: variant.id, sku: variant.sku, title: body.translations[0]!.title, image: null, options: [], price: Number(variant.price), on_hand: 0, pack_quantity: 1 },
        Number(form.quantity), Number(form.cost),
      );
    } catch (err: unknown) {
      if (productId) return setProblem(t("Admin.Receipts.lineNotAdded").replace("{name}", () => form.title.trim()));
      const kind = newProductProblem(err);
      setBarcodeTaken(kind === "barcodeTaken");
      if (kind !== "barcodeTaken") {
        setProblem(t(`Admin.Receipts.${kind === "nameTaken" ? "productNameTaken" : kind === "planLimit" ? "productPlanLimit" : "productNotCreated"}`));
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy.current) onClose(); }}>
      <DialogContent className="max-w-md" onCloseAutoFocus={(e) => { e.preventDefault(); onLeft(); }}>
        <DialogHeader>
          <DialogTitle>{t("Admin.Receipts.createProduct")}</DialogTitle>
          <DialogDescription>{t("Admin.Receipts.productHint")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          {problem && <p role="alert" className="rounded-lg bg-destructive/10 p-2.5 text-sm text-destructive">{problem}</p>}
          <fieldset disabled={saving || createdId !== null} className="space-y-4">
            <F id={`${id}-title`} label={t("Admin.ProductForm.labelTitle")} value={form.title} onChange={(title) => change({ title }, "title")} error={text.title} />
            {/* A scanner ends every code with Enter, which must not send the form. */}
            <div onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}>
              <F id={`${id}-barcode`} label={t("Admin.Variants.barcode")} value={form.barcode}
                onChange={(barcode) => { setBarcodeTaken(false); change({ barcode }); }} error={barcodeTaken ? copy.duplicateBarcode : undefined} />
            </div>
            <div>
              <label htmlFor={`${id}-category`} className={D_LABEL}>{t("Admin.ProductForm.category")}</label>
              <select
                id={`${id}-category`}
                value={form.categoryId}
                onChange={(e) => change({ categoryId: e.target.value }, "category")}
                aria-invalid={text.category ? "true" : "false"}
                aria-describedby={text.category ? `${id}-category-err` : undefined}
                className={cn(controlVariantsD(), "w-full")}
              >
                <option value="">{t("Admin.ProductForm.categoryRequired")}</option>
                {Array.isArray(categories) && categories.map((c) => <option key={c.id} value={c.id}>{categoryOptionTitle(c, locale)}</option>)}
              </select>
              {text.category && <p id={`${id}-category-err`} role="alert" className="mt-1.5 text-xs text-destructive">{text.category}</p>}
              {categories === "failed" && <p role="alert" className="mt-1.5 text-xs text-destructive">{t("Admin.ProductForm.loadError")}</p>}
              {Array.isArray(categories) && categories.length === 0 && <p className="mt-1.5 text-xs text-muted-foreground">{t("Admin.ProductForm.noCategories")}</p>}
            </div>
            <DecimalField id={`${id}-price`} label={t("Admin.ProductForm.labelPrice")} value={form.price} onChange={(v) => change({ price: v }, "price")} error={text.price} min={0.01} suffix="AZN" />
            <div className="grid grid-cols-2 gap-3">
              <DecimalField id={`${id}-cost`} label={t("Admin.Receipts.invoiceCost")} value={form.cost} onChange={(v) => change({ cost: v }, "cost")} error={text.cost} suffix="AZN" />
              <DecimalField id={`${id}-quantity`} label={t("Admin.Receipts.quantity")} value={form.quantity} onChange={(v) => change({ quantity: v }, "quantity")} error={text.quantity} min={1} />
            </div>
            {cost === 0 && (
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                <input type="checkbox" checked={form.free} onChange={(e) => change({ free: e.target.checked }, "cost")} className="size-4 accent-foreground" />
                {copy.costFree}
              </label>
            )}
            {isAboveSalePrice(cost, price) && (
              <p role="status" className="flex items-start gap-1.5 text-xs text-warning">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                {t("Admin.Receipts.aboveSalePrice").replace("{price}", formatAzn(price))}
              </p>
            )}
          </fieldset>
          <DialogFooter className="gap-2 sm:gap-2">
            <button type="button" disabled={saving} onClick={onClose} className={cn(dButtonVariants({ variant: "outline" }), "text-muted-foreground")}>
              {t("Admin.Common.close")}
            </button>
            <button type="submit" disabled={saving} className={dButtonVariants()}>
              {saving ? t("Admin.Common.saving") : t("Admin.Receipts.createAndAdd")}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
