import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { formatAddressDetails, formatSavedAddressCard } from "@/lib/address-details";
import { useAddressBook, type SavedAddress } from "@/lib/hooks/useAddressBook";
import { useDeliveryOptions } from "@/lib/delivery";
import { AccountSkeleton } from "./AccountSkeleton";
import { AddressForm } from "./AddressForm";

const MAX_ADDRESSES = 10;

/** #501 (spec FR-20): the customer's saved addresses in the profile: add, edit, delete and pick the default. */
export function AddressBook() {
  const { t } = useI18n();
  const book = useAddressBook(true);
  const { cities } = useDeliveryOptions("");
  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [actionError, setActionError] = useState(false);

  if (book.loading) return <AccountSkeleton variant="fields" />;
  if (book.loadFailed) return <Notice tone="danger">{t("AddressBook.loadFailed")}</Notice>;
  if (editing) {
    return (
      <AddressForm initial={editing === "new" ? null : editing} cities={cities}
        onSave={(input) => book.save(editing === "new" ? null : editing.id, input)} onCancel={() => setEditing(null)} />
    );
  }

  const act = async (run: () => Promise<unknown>) => setActionError((await run()) !== null);
  const remove = (a: SavedAddress) => {
    if (window.confirm(t("AddressBook.deleteConfirm"))) void act(() => book.remove(a.id));
  };

  return (
    <div className="flex flex-col gap-3">
      {book.addresses.length === 0 && <p className="text-[15px] text-muted-foreground">{t("AddressBook.empty")}</p>}
      {book.addresses.map((a) => {
        const details = formatAddressDetails(a, t);
        const card = formatSavedAddressCard(a, t("AddressBook.lineLabel"));
        return (
          <article key={a.id} className="flex flex-col gap-2 rounded-2xl border border-border p-4">
            <p className="font-medium text-ink">
              {card.title}
              {a.is_default && <span className="ml-2 text-[12px] font-normal text-muted-foreground">{t("AddressBook.defaultBadge")}</span>}
            </p>
            <p className="text-sm text-ink">{card.subtitle}</p>
            {details && <p className="text-[13px] text-muted-foreground">{details}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={dButtonVariants({ variant: "outline", size: "sm" })} onClick={() => setEditing(a)}>
                {t("AddressBook.edit")}
              </button>
              {!a.is_default && (
                <button type="button" className={dButtonVariants({ variant: "outline", size: "sm" })} onClick={() => void act(() => book.makeDefault(a.id))}>
                  {t("AddressBook.makeDefault")}
                </button>
              )}
              <button type="button" className={dButtonVariants({ variant: "ghost", size: "sm" })} onClick={() => remove(a)}>
                {t("AddressBook.delete")}
              </button>
            </div>
          </article>
        );
      })}
      {actionError && <Notice tone="danger">{t("AddressBook.saveFailed")}</Notice>}
      {book.addresses.length < MAX_ADDRESSES
        ? <button type="button" className={dButtonVariants({ variant: "default" })} onClick={() => setEditing("new")}>{t("AddressBook.add")}</button>
        : <p className="text-[13px] text-muted-foreground">{t("AddressBook.limit")}</p>}
    </div>
  );
}
