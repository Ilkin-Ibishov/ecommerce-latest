import { useEffect, useMemo, useState } from "react";
import type { Permission } from "@workspace/common";
import type { StoreRole } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Button } from "@/components/ui/button";
import { addMember } from "@/lib/team/team-api";
import { normalizeKeys } from "@/lib/team/permission-catalog";
import { refusalMessage } from "@/lib/team/team-labels";
import { COURIER_VALUE, canGiveRole, type Actor } from "@/lib/team/team-rules";
import { MemberRolePicker, pickerOptions } from "@/pages/admin/team/MemberRolePicker";
import { RoleBriefLines } from "@/pages/admin/team/RoleBriefLines";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (invite: "sent" | "failed" | null) => void;
  /** #542: the store roles the picker offers (only the default role while the role editor is off, §14.3). */
  roles?: readonly StoreRole[];
  /** #542: who adds; a holder of employees.manage may give only roles within their own keys (§11.2 rule 4). */
  actor?: Actor;
}

const OWNER_ACTOR: Actor = { isOwner: true, userId: null, permissions: [] };

export function formatPhone(val: string): string {
  let digits = val.replace(/\D/g, "");
  if (digits.startsWith("994")) return `+${digits}`;
  if (digits.startsWith("0")) return `+994${digits.slice(1)}`;
  if (digits.length > 0 && !digits.startsWith("9")) return `+994${digits}`;
  return digits ? `+${digits}` : "";
}

export function isValidAzPhone(phone: string): boolean {
  return /^\+994\d{9}$/.test(formatPhone(phone));
}

/** The picker's first choice: the default role (BA-7) when the actor may give it, else nothing chosen yet. */
export function initialRoleChoice(roles: readonly StoreRole[], actor: Actor): string {
  const preferred = roles.find((r) => r.is_default) ?? roles[0];
  return preferred && canGiveRole(actor, preferred.permissions) ? preferred.id : "";
}

/** #404 / #542 (rbac-v1.md §13.3, S22): add a seller with a store role, or a courier. No password: an invite goes. */
export function AddStaffModal({ open, onClose, onCreated, roles = [], actor = OWNER_ACTOR }: Props) {
  const { t } = useI18n();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [choice, setChoice] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setChoice(initialRoleChoice(roles, actor));
  }, [open, roles, actor]);

  const options = useMemo(() => pickerOptions(t, actor, roles, { value: choice }), [t, actor, roles, choice]);
  const chosen = roles.find((r) => r.id === choice);
  const briefKeys: readonly Permission[] | "courier" | null =
    choice === COURIER_VALUE ? "courier" : chosen ? normalizeKeys(chosen.permissions) : null;

  const resetForm = () => { setFullName(""); setPhone(""); setChoice(""); setError(null); };
  const handleClose = () => { resetForm(); onClose(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const formattedPhone = formatPhone(phone);
    if (!isValidAzPhone(formattedPhone)) {
      setError(t("Admin.Users.error.invalid_phone"));
      return;
    }
    if (!choice) return;
    setSaving(true);
    const result = await addMember({
      full_name: fullName.trim() || null,
      phone: formattedPhone,
      ...(choice === COURIER_VALUE ? { role: "courier" as const } : { role: "staff" as const, store_role_id: choice }),
    });
    setSaving(false);
    if (!result.ok) {
      setError(refusalMessage(t, result.refusal));
      return;
    }
    resetForm();
    const invite = result.data.invite_status;
    onCreated(invite === "sent" || invite === "failed" ? invite : null);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{t("Admin.Users.addStaff")}</DialogTitle>
          <DialogDescription>{t("Admin.Team.addText")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 pt-2">
          {error && <Notice tone="danger">{error}</Notice>}
          <Field label={t("Admin.Users.fullName")}>
            <Input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
          </Field>
          <Field label={t("Admin.Users.phone")} required>
            <Input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+994" className="font-mono" />
          </Field>
          <Field label={t("Admin.Users.role")}>
            <MemberRolePicker label={t("Admin.Users.role")} value={choice} options={options} onChange={setChoice} size="default" />
          </Field>
          {briefKeys && <RoleBriefLines keys={briefKeys} />}
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>{t("Admin.Common.cancel")}</Button>
            <Button type="submit" disabled={saving || !choice || !phone.trim()}>
              {saving ? t("Admin.Users.submitting") : t("Admin.Users.addStaff")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
