import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/context";
import { cashGet, type CashPerson } from "../cash/cash-api";
import { ExpenseForm } from "../money/ExpenseForm";

// A cash expense from the till (#613). The same form and save as "Kassadan xərc" on the Kassa page (POST /admin/expenses,
// paid from cash, today), so the expense counts in the till period, Kassa history and the money page with no extra
// work. The people for "Kim götürdü" load when the dialog opens, not on every till load. The cart is never touched.
export function ExpenseDialog({ userId, onSaved, onClose, onClosed }: {
  userId: string | null; // the signed-in seller: "Kim götürdü" opens on them when they are in the list
  onSaved: () => void;
  onClose: () => void;
  onClosed: () => void; // the dialog is gone: the page puts focus back in the search box
}) {
  const { t } = useI18n();
  const [people, setPeople] = useState<CashPerson[]>([]);
  useEffect(() => {
    let live = true;
    cashGet<{ items: CashPerson[] }>("/admin/cash/people").then((r) => { if (live) setPeople(r.items); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto" aria-describedby={undefined}
        onCloseAutoFocus={(e) => { e.preventDefault(); onClosed(); }}>
        <DialogHeader className="text-left">
          <DialogTitle>{t("Admin.Money.cashExpenseTitle")}</DialogTitle>
        </DialogHeader>
        {/* Focus opens on the first field, the amount; the seller cannot pick a bank or another day here. */}
        <ExpenseForm variant="dialog" people={people} owner={false} defaultPerson={userId} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  );
}
