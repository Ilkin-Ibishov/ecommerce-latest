import { useEffect, useState } from "react";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { cashGet } from "./cash-api";

interface ReservationRow { id: string; reservation_number: string | null; customer_name: string | null; effective_status: string }

// Picks the hold whose deposit is handed back (S7 AC 12). A fulfilled hold has no deposit left to return,
// so it is not offered; the database checks the cash paid on the hold either way.
export function ReservationPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ReservationRow[]>([]);
  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setRows([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      cashGet<{ items: ReservationRow[] }>(`/admin/reservations?limit=20&search=${encodeURIComponent(term)}`)
        .then((r) => { if (live) setRows(r.items.filter((x) => x.effective_status !== "fulfilled")); })
        .catch(() => { if (live) setRows([]); });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [search]);
  return (
    <div className="space-y-2">
      <Field label={t("Admin.Cash.reservationSearch")}>
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
      </Field>
      <Field label={t("Admin.Cash.reservationLabel")}
        hint={search.trim().length >= 2 && rows.length === 0 ? t("Admin.Cash.reservationNone") : undefined}>
        <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} disabled={rows.length === 0}>
          <option value="">—</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>{[r.reservation_number, r.customer_name].filter(Boolean).join(" · ")}</option>
          ))}
        </NativeSelect>
      </Field>
    </div>
  );
}
