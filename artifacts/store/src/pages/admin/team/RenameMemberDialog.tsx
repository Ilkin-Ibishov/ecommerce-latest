import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

/** #542 (S24): rename a seller or courier; the phone is not editable in v1. */
export function RenameMemberDialog({
  name, saving, error, onSave, onClose,
}: {
  /** The current name; null closes the dialog. */
  name: string | null;
  saving: boolean;
  error: string | null;
  onSave: (fullName: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  useEffect(() => { if (name !== null) setValue(name); }, [name]);
  const trimmed = value.trim();
  return (
    <Dialog open={name !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{t("Admin.Team.renameTitle")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed) onSave(trimmed);
          }}
        >
          {error && <Notice tone="danger">{error}</Notice>}
          <Field label={t("Admin.Team.renameLabel")} required>
            <Input value={value} maxLength={200} onChange={(e) => setValue(e.target.value)} autoFocus />
          </Field>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>{t("Admin.Common.cancel")}</Button>
            <Button type="submit" disabled={saving || !trimmed || trimmed === name}>{t("Admin.Common.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
