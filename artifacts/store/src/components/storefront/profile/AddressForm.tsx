import { useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { AddressDetailsFields } from "@/components/delivery/AddressDetailsFields";
import { ADDRESS_DETAIL_KEYS, type AddressDetails } from "@/lib/address-details";
import type { AddressBookError, SavedAddress, SavedAddressInput } from "@/lib/hooks/useAddressBook";
import type { DeliveryCity } from "@/lib/delivery";

interface AddressFormProps {
  initial: SavedAddress | null;
  cities: DeliveryCity[];
  onSave: (input: SavedAddressInput) => Promise<AddressBookError>;
  onCancel: () => void;
}

/** #501: add or edit one saved address in the profile. */
export function AddressForm({ initial, cities, onSave, onCancel }: AddressFormProps) {
  const { t } = useI18n();
  const [label, setLabel] = useState(initial?.label ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [line, setLine] = useState(initial?.address_line ?? "");
  const [details, setDetails] = useState<AddressDetails>(
    Object.fromEntries(ADDRESS_DETAIL_KEYS.map((k) => [k, initial?.[k] ?? ""])) as AddressDetails,
  );
  const [isDefault, setIsDefault] = useState(initial?.is_default ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<AddressBookError>(null);
  const [lineMissing, setLineMissing] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!line.trim()) { setLineMissing(true); return; }
    setSaving(true);
    const result = await onSave({ label: label.trim() || null, city: city || null, address_line: line.trim(), ...details,
      ...(initial?.is_default ? {} : { is_default: isDefault }) });
    setSaving(false);
    setError(result);
    if (!result) onCancel();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl border border-border p-5" noValidate>
      <Field id="address-form-label" label={t("AddressBook.labelLabel")}>
        <Input value={label} maxLength={40} placeholder={t("AddressBook.labelPlaceholder")} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      {cities.length > 0 && (
        <Field id="address-form-city" label={t("AddressBook.cityLabel")}>
          <NativeSelect value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">{t("AddressBook.cityNone")}</option>
            {cities.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </NativeSelect>
        </Field>
      )}
      <Field id="address-form-line" label={t("AddressBook.lineLabel")} required error={lineMissing ? t("Checkout.fieldRequired") : undefined}>
        <Textarea rows={2} value={line} maxLength={500} placeholder={t("Profile.addressPlaceholder")}
          onChange={(e) => { setLine(e.target.value); setLineMissing(false); }} />
      </Field>
      <AddressDetailsFields idPrefix="address-form" value={details} onChange={setDetails} />
      {!initial?.is_default && (
        <Checkbox label={t("AddressBook.makeDefault")} checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
      )}
      {error && <Notice tone="danger">{t(error === "limit" ? "AddressBook.limit" : "AddressBook.saveFailed")}</Notice>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={dButtonVariants({ variant: "default" })}>{t("AddressBook.save")}</button>
        <button type="button" onClick={onCancel} className={dButtonVariants({ variant: "outline" })}>{t("AddressBook.cancel")}</button>
      </div>
    </form>
  );
}
