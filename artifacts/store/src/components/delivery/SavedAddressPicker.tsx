import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { formatAddressDetails, formatSavedAddressCard } from "@/lib/address-details";
import type { SavedAddress } from "@/lib/hooks/useAddressBook";

interface SavedAddressPickerProps {
  addresses: SavedAddress[];
  /** The picked saved address, or "" for a new one typed below. */
  value: string;
  onChange: (id: string) => void;
}

/** #501: the customer's saved addresses as cards at checkout, with a "New address" choice last. */
export function SavedAddressPicker({ addresses, value, onChange }: SavedAddressPickerProps) {
  const { t } = useI18n();
  if (addresses.length === 0) return null;
  const card = (checked: boolean) =>
    cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition-colors",
      checked ? "border-ink shadow-[inset_0_0_0_1px_hsl(var(--foreground))]" : "border-border hover:border-foreground/30");
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-ink">{t("AddressBook.savedTitle")}</legend>
      {addresses.map((a) => {
        const details = formatAddressDetails(a, t);
        const addressCard = formatSavedAddressCard(a, t("AddressBook.lineLabel"));
        return (
          <label key={a.id} className={card(value === a.id)}>
            <input type="radio" name="saved-address" className="mt-1 accent-[hsl(var(--foreground))]" checked={value === a.id}
              onChange={() => onChange(a.id)} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-ink">
                {addressCard.title}
                {a.is_default && <span className="ml-2 text-[12px] font-normal text-muted-foreground">{t("AddressBook.defaultBadge")}</span>}
              </span>
              <span className="text-ink">{addressCard.subtitle}</span>
              {details && <span className="text-[13px] text-muted-foreground">{details}</span>}
            </span>
          </label>
        );
      })}
      <label className={card(value === "")}>
        <input type="radio" name="saved-address" className="mt-1 accent-[hsl(var(--foreground))]" checked={value === ""}
          onChange={() => onChange("")} />
        <span className="font-medium text-ink">{t("AddressBook.newAddress")}</span>
      </label>
    </fieldset>
  );
}
