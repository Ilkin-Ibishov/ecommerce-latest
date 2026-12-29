import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readErrorText } from "@/lib/supabase/read-error";
import { selectAdminOrder, selectOrderCancellation } from "@/lib/queries/admin-reads";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { makeApiError } from "./constants";
import { refusedLinesPayload } from "./RefusedLinesInput";
import {
  EMPTY_DELIVERY_WINDOW,
  initialDeliveryWindow,
  sameDeliveryWindow,
  validateDeliveryWindow,
  type DeliveryWindowInput,
} from "@/lib/delivery-time";

export function useOrderDetail(id: string) {
  const { t } = useI18n();
  const apiError = makeApiError(t);
  const tRef = useRef(t);
  tRef.current = t;
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newStatus, setNewStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [statusErrorMsg, setStatusErrorMsg] = useState("");
  const [feeErrorMsg, setFeeErrorMsg] = useState("");
  const [feeRequiredError, setFeeRequiredError] = useState(false);
  // S4: units refused at the door, per order line, sent with the delivered status.
  const [refused, setRefused] = useState<Record<string, string>>({});
  // #497 (BR-16): every cancel from the order page says why.
  const [cancelReason, setCancelReason] = useState("");
  const [cancellation, setCancellation] = useState<{ reason: string | null; cancelled_by_role: string } | null>(null);
  // #614: agreed delivery/pickup window pre-filled ONLY from a real customer day choice (never from ASAP).
  const [initialWindow, setInitialWindow] = useState<DeliveryWindowInput>({ ...EMPTY_DELIVERY_WINDOW });
  const [windowInput, setWindowInput] = useState<DeliveryWindowInput>({ ...EMPTY_DELIVERY_WINDOW });

  // Delivery fee state
  const [deliveryFeeInput, setDeliveryFeeInput] = useState("");
  const [feeSaving, setFeeSaving] = useState(false);
  const [feeSaved, setFeeSaved] = useState(false);

  // Admin notes state
  const [adminNotes, setAdminNotes] = useState("");
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  // quiet: read again without the loading screen (after an S9 call, transfer or edit changed the order).
  const loadOrder = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setLoadError(null);
    const supabase = createClient();
    try {
      const { data, error: fetchErr } = await selectAdminOrder(supabase, id);

      if (fetchErr) {
        if (fetchErr.code === "PGRST116") {
          setOrder(null);
        } else {
          setOrder(null);
          setLoadError(readErrorText(fetchErr, tRef.current("Admin.Common.error")));
        }
        return;
      }

      setOrder(data);
      setNewStatus(data?.status ?? "");
      const initWin = initialDeliveryWindow(data);
      setInitialWindow(initWin);
      setWindowInput(initWin);
      if (data?.status === "cancelled") {
        // The owner reads why; for a seller the row is not visible and nothing shows.
        try {
          const { data: row } = await selectOrderCancellation(supabase, id);
          setCancellation(row ?? null);
        } catch {
          setCancellation(null);
        }
      }
      setDeliveryFeeInput(
        data?.delivery_fee_azn !== null && data?.delivery_fee_azn !== undefined
          ? String(data.delivery_fee_azn)
          : ""
      );
      const rawNotes = data?.order_admin_notes;
      const noteText = Array.isArray(rawNotes)
        ? rawNotes[0]?.notes
        : rawNotes && typeof rawNotes === "object" && "notes" in rawNotes
          ? (rawNotes as { notes?: string | null }).notes
          : null;
      setAdminNotes(noteText ?? "");
    } catch (err: unknown) {
      setOrder(null);
      setLoadError(err instanceof Error ? err.message : tRef.current("Admin.Common.networkError"));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  // S4 (AC 5): a short courier assignment names each short variant with its on hand and need.
  const statusError = (data: { error?: unknown; items?: unknown }): string => {
    const message = apiError(data.error, t("Admin.OrderDetail.failedToUpdate"));
    if (data.error !== "short_on_hand" || !Array.isArray(data.items)) return message;
    const lines = data.items.map((raw: { title?: string | null; sku?: string | null; variant_id?: string; on_hand?: number; needed?: number }) =>
      t("Admin.OrderDetail.shortOnHandItem")
        .replace("{name}", [raw.title, raw.sku].filter(Boolean).join(" · ") || String(raw.variant_id ?? ""))
        .replace("{onHand}", String(raw.on_hand ?? ""))
        .replace("{needed}", String(raw.needed ?? "")));
    return [message, ...lines].join(" ");
  };

  const handleSaveStatus = async () => {
    if (saving || newStatus === order.status) return;
    if (newStatus === "cancelled" && cancelReason.trim() === "") {
      setStatusErrorMsg(t("Admin.OrderDetail.cancelReasonRequired"));
      return;
    }

    setSaving(true); setError(""); setStatusErrorMsg(""); setFeeRequiredError(false);
    try {
      const refusedLines = newStatus === "delivered" ? refusedLinesPayload(refused) : [];
      const confirmWindow =
        newStatus === "phone_verified" &&
        order.status === "pending" &&
        windowInput.date !== "" &&
        !sameDeliveryWindow(windowInput, initialWindow)
          ? { date: windowInput.date, start: windowInput.start || null, end: windowInput.end || null }
          : undefined;
      if (confirmWindow && validateDeliveryWindow(windowInput)) {
        setStatusErrorMsg(t("DeliveryTime.agreedWindowInvalid"));
        setSaving(false);
        return;
      }
      const res = await adminFetch(apiUrl(`/admin/orders/${id}/status`), {
        method: "PATCH",
        body: JSON.stringify(refusedLines.length ? { status: newStatus, refused_lines: refusedLines }
          : newStatus === "cancelled" ? { status: newStatus, cancel_reason: cancelReason.trim() }
            : confirmWindow ? { status: newStatus, delivery_window: confirmWindow } : { status: newStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusErrorMsg(statusError(data));
        if (data.error === "delivery_fee_required") setFeeRequiredError(true);
      } else {
        setRefused({});
        if (newStatus === "cancelled") setCancellation({ reason: cancelReason.trim(), cancelled_by_role: "owner" });
        setCancelReason("");
        setOrder((prev: any) => ({
          ...prev,
          status: newStatus,
          delivery_fee_azn: data.delivery_fee !== undefined ? data.delivery_fee : prev.delivery_fee_azn,
          total_azn: data.total !== undefined ? data.total : prev.total_azn,
          ...(confirmWindow ? {
            delivery_time_choice: "date",
            promised_from: confirmWindow.date,
            promised_to: confirmWindow.date,
            delivery_slot_start: confirmWindow.start,
            delivery_slot_end: confirmWindow.end,
          } : {}),
        }));
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } catch {
      setStatusErrorMsg(t("Admin.Common.networkError"));
    }
    setSaving(false);
  };

  const handleSaveFee = async () => {
    if (feeSaving || deliveryFeeInput.trim() === "") return;
    setFeeSaving(true);
    setError("");
    setFeeErrorMsg("");
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${id}/status`), {
        method: "PATCH",
        body: JSON.stringify({ delivery_fee_azn: deliveryFeeInput.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeeErrorMsg(apiError(data.error, t("Admin.OrderDetail.failedToUpdate")));
      } else {
        setFeeRequiredError(false);
        setStatusErrorMsg("");
        setOrder((prev: any) => ({
          ...prev,
          delivery_fee_azn: data.delivery_fee !== undefined ? data.delivery_fee : Number(deliveryFeeInput),
          total_azn: data.total !== undefined ? data.total : prev.total_azn,
        }));
        setFeeSaved(true);
        setTimeout(() => setFeeSaved(false), 2000);
      }
    } catch {
      setFeeErrorMsg(t("Admin.Common.networkError"));
    }
    setFeeSaving(false);
  };

  const handleSaveNotes = async () => {
    if (notesSaving) return;
    setNotesSaving(true);
    setNotesSaved(false);
    setError("");
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${id}/notes`), {
        method: "PATCH",
        body: JSON.stringify({ notes: adminNotes }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(apiError(data.error, t("Admin.Common.error")));
      } else {
        setNotesSaved(true);
        setTimeout(() => setNotesSaved(false), 2000);
      }
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setNotesSaving(false);
    }
  };

  const handleAcceptOrder = async (input: { fee: string; window: DeliveryWindowInput }): Promise<string | null> => {
    if (saving || !order || order.status !== "pending") return null;
    const trimmedFee = input.fee.trim();
    const hasFee = trimmedFee !== "";
    if (hasFee) {
      const parsed = Number(trimmedFee);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return t("Admin.OrderDetail.err_invalid_fee");
      }
    }
    const hasWindow = input.window.date !== "";
    if (hasWindow && validateDeliveryWindow(input.window)) {
      return t("DeliveryTime.agreedWindowInvalid");
    }
    const confirmWindow =
      hasWindow && !sameDeliveryWindow(input.window, initialWindow)
        ? { date: input.window.date, start: input.window.start || null, end: input.window.end || null }
        : undefined;

    const sendFee =
      !order.delivery_method_id &&
      hasFee &&
      (order.delivery_fee_azn == null || Number(trimmedFee) !== Number(order.delivery_fee_azn));
    const body: Record<string, unknown> = { status: "phone_verified" };
    if (confirmWindow) body.delivery_window = confirmWindow;
    if (sendFee) body.delivery_fee_azn = trimmedFee;

    setSaving(true);
    setError("");
    setStatusErrorMsg("");
    setFeeRequiredError(false);
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${id}/status`), {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return statusError(data);
      }
      if (sendFee) setDeliveryFeeInput(trimmedFee);
      setNewStatus("phone_verified");
      if (confirmWindow) {
        const nextWin: DeliveryWindowInput = {
          date: confirmWindow.date,
          start: confirmWindow.start ?? "",
          end: confirmWindow.end ?? "",
        };
        setInitialWindow(nextWin);
        setWindowInput(nextWin);
      }
      setOrder((prev: any) => ({
        ...prev,
        status: "phone_verified",
        delivery_fee_azn: data.delivery_fee !== undefined ? data.delivery_fee : (sendFee ? Number(trimmedFee) : prev.delivery_fee_azn),
        total_azn: data.total !== undefined ? data.total : prev.total_azn,
        ...(confirmWindow ? {
          delivery_time_choice: "date",
          promised_from: confirmWindow.date,
          promised_to: confirmWindow.date,
          delivery_slot_start: confirmWindow.start,
          delivery_slot_end: confirmWindow.end,
        } : {}),
      }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      return null;
    } catch {
      return t("Admin.Common.networkError");
    } finally {
      setSaving(false);
    }
  };

  return {
    apiError, order, loading, loadError, loadOrder, newStatus, setNewStatus, saving, saved, error, setError,
    statusErrorMsg, setStatusErrorMsg, feeErrorMsg, setFeeErrorMsg, feeRequiredError, setFeeRequiredError,
    deliveryFeeInput, setDeliveryFeeInput, feeSaving, feeSaved, adminNotes, setAdminNotes, notesSaving, notesSaved,
    handleSaveStatus, handleAcceptOrder, handleSaveFee, handleSaveNotes, refused, setRefused, cancelReason, setCancelReason, cancellation,
    windowInput, setWindowInput,
  };
}
