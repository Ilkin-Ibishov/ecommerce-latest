import { useState, type Dispatch, type SetStateAction } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { receiptErrorKey } from "@/lib/receipt-error";
import type { SupplierItem } from "@/components/admin/SupplierModal";
import type { ReceiptDetailResponse } from "./types";

type SupplierOption = Pick<SupplierItem, "id" | "name">;

/** The receipt's own supplier is always offered: it can be inactive, or the list can still be on its way. */
export function supplierOptions(receipt: Pick<ReceiptDetailResponse, "supplier_id" | "supplier_name">, active: SupplierOption[]): SupplierOption[] {
  const { supplier_id: id, supplier_name: name } = receipt;
  return id && !active.some((s) => s.id === id) ? [{ id, name: name ?? "—" }, ...active] : active;
}

interface Params {
  receipt: ReceiptDetailResponse | null;
  receiptId: string | undefined;
  seesCost: boolean;
  fetchReceipt: () => Promise<unknown>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  setActionLoading: Dispatch<SetStateAction<boolean>>;
}

// Header editing state (STK-006)
export function useReceiptHeaderEdit({
  receipt,
  receiptId,
  seesCost,
  fetchReceipt,
  setErrorMsg,
  setActionLoading,
}: Params) {
  const { t } = useI18n();
  const [editingHeader, setEditingHeader] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [suppliersFailed, setSuppliersFailed] = useState(false);
  const [editSupplierId, setEditSupplierId] = useState("");
  const [editPostingDate, setEditPostingDate] = useState("");
  const [editReferenceNote, setEditReferenceNote] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editAdditionalCosts, setEditAdditionalCosts] = useState("");

  const openHeaderEditor = async () => {
    if (!receipt) return;
    setEditSupplierId(receipt.supplier_id ?? "");
    setEditPostingDate(receipt.posting_date ? receipt.posting_date.slice(0, 10) : "");
    setEditReferenceNote(receipt.reference_note ?? "");
    setEditNote(receipt.note ?? "");
    setEditAdditionalCosts(
      receipt.additional_costs != null ? String(receipt.additional_costs) : "",
    );
    setSuppliers(supplierOptions(receipt, []));
    setSuppliersFailed(false);
    setEditingHeader(true);
    try {
      const res = await adminJson<SupplierItem[] | { items?: SupplierItem[] }>(apiUrl("/admin/suppliers?limit=200&active=true"));
      const list = Array.isArray(res) ? res : (res?.items ?? []);
      setSuppliers(supplierOptions(receipt, list.filter((s) => s.is_active)));
    } catch {
      setSuppliersFailed(true);
    }
  };

  /** A supplier just created from the editor. One saved as not active is not offered. */
  const addSupplier = (saved: SupplierItem) => {
    if (!saved.is_active) return;
    setSuppliers((all) => [...all, saved]);
    setEditSupplierId(saved.id);
  };

  const handleSaveHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptId) return;
    setActionLoading(true);
    setErrorMsg(null);
    const payload: {
      supplier_id: string | null;
      posting_date?: string;
      reference_note: string | null;
      note: string | null;
      additional_costs?: number;
    } = {
      supplier_id: editSupplierId || null,
      posting_date: editPostingDate ? `${editPostingDate}T12:00:00Z` : undefined,
      reference_note: editReferenceNote.trim() || null,
      note: editNote.trim() || null,
    };
    if (seesCost && editAdditionalCosts.trim() !== "") {
      const parsedCost = Number(editAdditionalCosts);
      if (!Number.isFinite(parsedCost) || parsedCost < 0) {
        setErrorMsg(t("Admin.Receipts.costsNonNegative"));
        setActionLoading(false);
        return;
      }
      payload.additional_costs = parsedCost;
    } else if (seesCost) {
      payload.additional_costs = 0;
    }

    try {
      await adminJson<Record<string, unknown>>(apiUrl(`/admin/receipts/${receiptId}`), {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setEditingHeader(false);
      await fetchReceipt();
    } catch (err: unknown) {
      setErrorMsg(t(receiptErrorKey(err)));
    } finally {
      setActionLoading(false);
    }
  };

  return {
    editingHeader,
    setEditingHeader,
    suppliers,
    suppliersFailed,
    addSupplier,
    editSupplierId,
    setEditSupplierId,
    editPostingDate,
    setEditPostingDate,
    editReferenceNote,
    setEditReferenceNote,
    editNote,
    setEditNote,
    editAdditionalCosts,
    setEditAdditionalCosts,
    openHeaderEditor,
    handleSaveHeader,
  };
}

export type ReceiptHeaderEdit = ReturnType<typeof useReceiptHeaderEdit>;
