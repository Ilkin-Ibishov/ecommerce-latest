import { useId, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Input } from "@/components/ui/input";
import { D_RESULT_ACTION, D_RESULT_LIST, D_RESULT_ROW } from "@/lib/design/d-classes";
import { keepEnterInBox } from "@/lib/keep-enter-in-box";
import { createClient } from "@/lib/supabase/client";
import { useTypeahead } from "@/lib/hooks/useTypeahead";
import { formatDate } from "@/lib/format-date";
import { canSearchPastCustomers, findPastCustomers, type PastCustomer } from "@/lib/queries/past-customers";

const search = (text: string): Promise<PastCustomer[]> => findPastCustomers(createClient(), text);
const asItems = (found: PastCustomer[]): PastCustomer[] => found;

/**
 * #930: finds an earlier customer of the store by name or phone for a phone or WhatsApp order. Picking one hands their
 * name and phone to the form and clears the box; the form's fields stay editable.
 */
export function PastCustomerSearch({ onPick, disabled }: { onPick: (customer: PastCustomer) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const [query, setQuery] = useState("");
  const { items, searching, miss, type, clear } = useTypeahead(search, asItems, { ready: canSearchPastCustomers });

  const pick = (customer: PastCustomer) => {
    onPick(customer);
    setQuery("");
    clear();
  };

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-sm font-medium text-ink">{t("Admin.OrderDesk.pastCustomerLabel")}</label>
      <Input
        id={inputId}
        type="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); type(e.target.value); }}
        aria-describedby={hintId}
        autoComplete="off"
        enterKeyHint="search"
        onKeyDown={keepEnterInBox}
        disabled={disabled}
      />
      <p id={hintId} className="text-xs text-muted-foreground">{t("Admin.OrderDesk.pastCustomerHint")}</p>
      <div aria-live="polite" className="text-xs text-muted-foreground">
        {searching && t("Admin.OrderDesk.searching")}
        {miss?.kind === "notFound" && t("Admin.OrderDesk.pastCustomerNone")}
        {miss?.kind === "failed" && <span className="text-destructive">{t("Admin.OrderDesk.pastCustomerFailed")}</span>}
      </div>
      {items.length > 0 && (
        <ul className={D_RESULT_LIST}>
          {items.map((customer) => (
            <li key={customer.phone} className={D_RESULT_ROW}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{customer.name}</p>
                <p className="text-xs text-muted-foreground">
                  <span dir="ltr">{customer.phone}</span>
                  {" · "}
                  {t("Admin.OrderDesk.pastCustomerLast").replace("{date}", formatDate(customer.lastOrderAt))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => pick(customer)}
                aria-label={t("Admin.OrderDesk.pastCustomerPickAria").replace("{name}", customer.name)}
                className={D_RESULT_ACTION}
              >
                {t("Admin.OrderDesk.pastCustomerPick")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
