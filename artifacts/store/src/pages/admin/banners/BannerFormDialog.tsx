import { useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { dButtonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { isSafeBannerUrl } from "@workspace/common";
import { BannerDestinationField, type DestinationMode } from "./BannerDestinationField";
import { BannerImageField } from "./BannerImageField";
import { isProductDestination, type Banner, type BannerProductOption } from "./banner-helpers";
import type { BannerPayload } from "./useBannersData";

interface BannerFormDialogProps {
  editing: Banner | null;
  nextSortOrder: number;
  products: BannerProductOption[];
  productsLoading: boolean;
  productsError: string;
  onClose: () => void;
  onSave: (editingId: string | null, payload: BannerPayload) => Promise<void>;
}

function initialFormFor(editing: Banner | null, nextSortOrder: number): BannerPayload {
  if (!editing) {
    return { title: "", subtitle: "", image_url: "", cta_text: "", cta_url: "", sort_order: nextSortOrder, active: true };
  }
  return {
    title: editing.title,
    subtitle: editing.subtitle ?? "",
    image_url: editing.image_url ?? "",
    cta_text: editing.cta_text ?? "",
    cta_url: editing.cta_url ?? "",
    sort_order: editing.sort_order,
    active: editing.active,
  };
}

export function BannerFormDialog({
  editing,
  nextSortOrder,
  products,
  productsLoading,
  productsError,
  onClose,
  onSave,
}: BannerFormDialogProps) {
  const { t } = useI18n();
  const initialForm = useMemo(() => initialFormFor(editing, nextSortOrder), [editing, nextSortOrder]);
  const [form, setForm] = useState<BannerPayload>(initialForm);
  const [destinationMode, setDestinationMode] = useState<DestinationMode>(
    () => (isProductDestination(initialForm.cta_url) ? "product" : "custom"),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const { confirmDiscard, dialogProps: unsavedDialogProps } = useUnsavedChanges(dirty);
  const requestClose = () => confirmDiscard(onClose);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setError(t("Admin.Banners.titleRequired"));
      return;
    }
    const ctaUrl = form.cta_url.trim();
    if (!isSafeBannerUrl(ctaUrl)) {
      setError(t("Admin.Banners.invalidCtaUrl"));
      return;
    }
    const imageUrl = form.image_url.trim();
    if (!isSafeBannerUrl(imageUrl)) {
      setError(t("Admin.Banners.invalidImageUrl"));
      return;
    }

    setSaving(true);
    setError("");
    try {
      await onSave(editing?.id ?? null, {
        ...form,
        title,
        subtitle: form.subtitle.trim(),
        cta_text: form.cta_text.trim(),
        cta_url: ctaUrl,
        image_url: imageUrl,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open onOpenChange={(nextOpen) => { if (!nextOpen) requestClose(); }}>
        <DialogContent aria-describedby={undefined} className="p-0 gap-0">
          <DialogHeader className="px-6 py-4 border-b border-border text-left">
            <DialogTitle>{editing ? t("Admin.Banners.editBanner") : t("Admin.Banners.newBanner")}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">
                {error}
              </div>
            )}

            <BannerImageField
              imageUrl={form.image_url}
              onImageUrlChange={(url) => setForm((f) => ({ ...f, image_url: url }))}
              onError={setError}
            />

            <Field label={t("Admin.Banners.labelTitle")}>
              <Input
                name="title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={t("Admin.Banners.placeholderTitle")}
              />
            </Field>

            <Field label={t("Admin.Banners.labelSubtitle")}>
              <Input
                name="subtitle"
                value={form.subtitle}
                onChange={(e) => setForm((f) => ({ ...f, subtitle: e.target.value }))}
                placeholder={t("Admin.Banners.placeholderSubtitle")}
              />
            </Field>

            <Field label={t("Admin.Banners.labelCtaText")}>
              <Input
                name="cta_text"
                value={form.cta_text}
                onChange={(e) => setForm((f) => ({ ...f, cta_text: e.target.value }))}
                placeholder={t("Admin.Banners.placeholderCtaText")}
              />
            </Field>

            <BannerDestinationField
              mode={destinationMode}
              onModeChange={setDestinationMode}
              ctaUrl={form.cta_url}
              onCtaUrlChange={(url) => setForm((f) => ({ ...f, cta_url: url }))}
              products={products}
              productsLoading={productsLoading}
              productsError={productsError}
            />

            <div className="pt-1">
              <Switch
                checked={form.active}
                onCheckedChange={(checked) => setForm((f) => ({ ...f, active: checked }))}
                label={t("Admin.Banners.labelActive")}
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button type="submit" disabled={saving} className={cn(dButtonVariants(), "flex-1")}>
                {saving ? t("Admin.Common.saving") : editing ? t("Admin.Banners.saveChanges") : t("Admin.Banners.createBanner")}
              </button>
              <button type="button" onClick={requestClose} className={dButtonVariants({ variant: "secondary" })}>
                {t("Admin.Common.cancel")}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog {...unsavedDialogProps} />
    </>
  );
}
