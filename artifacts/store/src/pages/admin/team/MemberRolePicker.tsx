import type { StoreRole } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { NativeSelect } from "@/components/ui/input";
import { roleDisplayName } from "@/lib/team/team-labels";
import { COURIER_VALUE, canGiveRole, canMakeCourier, type Actor } from "@/lib/team/team-rules";

export interface PickerOption {
  value: string;
  label: string;
  disabled: boolean;
}

/**
 * #542 (§11.2 rule 4, §14.3): the roles a member can be given. Roles stronger than a non-owner actor are listed but
 * disabled and marked, so the actor sees why. With the role editor off the API lists only the default role; the
 * member's current role is kept in the list so the select shows it.
 */
export function pickerOptions(
  t: (key: string) => string,
  actor: Actor,
  roles: readonly StoreRole[],
  current: { value: string; name?: string | null },
): PickerOption[] {
  const options: PickerOption[] = roles.map((r) => {
    const allowed = canGiveRole(actor, r.permissions);
    const name = roleDisplayName(t, r);
    return {
      value: r.id,
      label: allowed ? name : fill(t("Admin.Team.strongerOption"), { name }),
      disabled: !allowed && r.id !== current.value,
    };
  });
  if (current.value && current.value !== COURIER_VALUE && !roles.some((r) => r.id === current.value)) {
    options.unshift({ value: current.value, label: current.name ?? current.value, disabled: false });
  }
  const courierOk = canMakeCourier(actor);
  options.push({
    value: COURIER_VALUE,
    label: courierOk ? t("Admin.Team.courier") : fill(t("Admin.Team.strongerOption"), { name: t("Admin.Team.courier") }),
    disabled: !courierOk && current.value !== COURIER_VALUE,
  });
  if (!current.value) options.unshift({ value: "", label: t("Admin.Team.pickRole"), disabled: true });
  return options;
}

export function MemberRolePicker({
  label, value, options, disabled, onChange, size = "sm",
}: {
  label: string;
  value: string;
  options: PickerOption[];
  disabled?: boolean;
  onChange: (value: string) => void;
  size?: "sm" | "default";
}) {
  const { t } = useI18n();
  return (
    <NativeSelect
      aria-label={label}
      value={value}
      size={size}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="w-full max-w-60"
      title={disabled ? t("Admin.Team.lock.view_only") : undefined}
    >
      {options.map((o) => (
        <option key={o.value || "none"} value={o.value} disabled={o.disabled}>{o.label}</option>
      ))}
    </NativeSelect>
  );
}
