import { useEffect, useState, type ChangeEvent } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { ADDRESS_DETAIL_MAX, type AddressDetailKey, type AddressDetails } from "@/lib/address-details";

interface AddressDetailsFieldsProps {
  value: AddressDetails;
  onChange: (next: AddressDetails) => void;
  /** Checkout uses "touch", the phone-order form "default". */
  size?: "default" | "touch";
  idPrefix: string;
}

/**
 * #500: the optional parts of a delivery address under the text address, folded in a native disclosure so the
 * required field stays first. Opens by itself when a value is filled, and stays open while the user clears a field.
 */
export function AddressDetailsFields({ value, onChange, size = "default", idPrefix }: AddressDetailsFieldsProps) {
  const { t } = useI18n();
  const filled = Object.values(value).some((v) => v.trim() !== "");
  const [open, setOpen] = useState(filled);
  useEffect(() => { if (filled) setOpen(true); }, [filled]);
  const set = (key: AddressDetailKey) => (e: ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: e.target.value });
  const input = (key: AddressDetailKey, autoComplete?: string, placeholder?: string) => (
    <Input size={size} className="rounded-[10px]" value={value[key]} maxLength={ADDRESS_DETAIL_MAX}
      autoComplete={autoComplete} placeholder={placeholder} onChange={set(key)} />
  );
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="group rounded-[10px] border px-3.5 py-2.5">
      <summary className="cursor-pointer text-sm font-medium text-ink marker:text-muted-foreground">
        {t("Delivery.detailsToggle")}
      </summary>
      <p className="mt-1 text-[13px] text-muted-foreground">{t("Delivery.detailsHint")}</p>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field id={`${idPrefix}-building`} label={t("Delivery.detailBuilding")}>{input("building", "address-line2")}</Field>
        <Field id={`${idPrefix}-entrance`} label={t("Delivery.detailEntrance")}>{input("entrance")}</Field>
        <Field id={`${idPrefix}-floor`} label={t("Delivery.detailFloor")}>{input("floor")}</Field>
        <Field id={`${idPrefix}-apartment`} label={t("Delivery.detailApartment")}>{input("apartment", "address-line3")}</Field>
        <Field id={`${idPrefix}-landmark`} label={t("Delivery.detailLandmark")} className="col-span-2 sm:col-span-4">
          {input("landmark", undefined, t("Delivery.landmarkPlaceholder"))}
        </Field>
      </div>
    </details>
  );
}
