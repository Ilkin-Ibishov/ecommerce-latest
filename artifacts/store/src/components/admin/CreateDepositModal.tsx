import { useState, useEffect, useRef } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface LookupVariantItem {
  variant_id: string;
  sku: string | null;
  title: string;
  price: number;
  available: number | null;
}

interface CounterLookupPayload {
  matched_by?: string;
  items?: LookupVariantItem[];
  error?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export function CreateDepositModal({ open, onClose, onCreated }: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const [results, setResults] = useState<LookupVariantItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<LookupVariantItem | null>(null);

  const [quantity, setQuantity] = useState("1");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [agreedPrice, setAgreedPrice] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const priceTouchedRef = useRef(false);

  const resetForm = () => {
    requestSeqRef.current += 1;
    priceTouchedRef.current = false;
    setSearchQuery("");
    setResults([]);
    setLookupError(null);
    setSelectedVariant(null);
    setQuantity("1");
    setCustomerName("");
    setCustomerPhone("");
    setAgreedPrice("");
    setPaidAmount("");
    setNotes("");
    setExpiresAt("");
    setSaving(false);
    setError(null);
    setSearching(false);
  };

  useEffect(() => {
    resetForm();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setResults([]);
      setLookupError(null);
      setSearching(false);
      return;
    }

    const seq = ++requestSeqRef.current;
    const timer = setTimeout(async () => {
      setSearching(true);
      setLookupError(null);
      try {
        const res = await adminFetch(
          apiUrl(`/admin/counter/lookup?q=${encodeURIComponent(trimmed)}`),
        );
        const payload: CounterLookupPayload = await res.json().catch(() => ({}));
        if (seq !== requestSeqRef.current) return;
        if (!res.ok) {
          setResults([]);
          setLookupError(payload.error || `Failed to load variants (${res.status})`);
          return;
        }
        const items = Array.isArray(payload.items) ? payload.items : [];
        setResults(items);
      } catch (err: unknown) {
        if (seq !== requestSeqRef.current) return;
        setResults([]);
        setLookupError(err instanceof Error ? err.message : "Failed to load variants");
      } finally {
        if (seq === requestSeqRef.current) {
          setSearching(false);
        }
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [open, searchQuery]);

  const handleSelectVariant = (item: LookupVariantItem) => {
    setSelectedVariant(item);
    if (!priceTouchedRef.current) {
      setAgreedPrice(String(item.price));
    }
    setResults([]);
    setSearchQuery("");
    setLookupError(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    if (!selectedVariant || !customerName.trim() || !customerPhone.trim()) {
      setError("Please fill in variant, customer name, and phone.");
      return;
    }
    const priceNum = parseFloat(agreedPrice);
    const paidNum = paidAmount ? parseFloat(paidAmount) : 0;
    const qtyNum = parseFloat(quantity);
    if (isNaN(qtyNum) || qtyNum <= 0) {
      setError("Please enter a valid quantity.");
      return;
    }
    if (isNaN(priceNum) || priceNum < 0) {
      setError("Please enter a valid agreed price.");
      return;
    }
    if (isNaN(paidNum) || paidNum < 0 || paidNum > priceNum) {
      setError("Deposit amount cannot be negative or exceed agreed price.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        variant_id: selectedVariant.variant_id,
        quantity: qtyNum,
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        hold_type: "deposit",
        agreed_price: priceNum,
        paid_amount: paidNum,
      };
      if (notes.trim()) {
        payload.notes = notes.trim();
      }
      if (expiresAt) {
        payload.expires_at = new Date(expiresAt).toISOString();
      }

      const res = await adminFetch(apiUrl("/admin/reservations"), {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const json: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(json.error || "Failed to create reservation");
      }
      setSaving(false);
      resetForm();
      onCreated();
      onClose();
    } catch (err: unknown) {
      setSaving(false);
      setError(err instanceof Error ? err.message : "Failed to create deposit");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New Counter Deposit / Reservation</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {error && (
            <div role="alert" className="p-2 rounded bg-destructive/10 text-destructive">
              {error}
            </div>
          )}
          <div>
            <label htmlFor="deposit-variant-search" className="font-semibold block mb-1">
              Item / Variant
            </label>
            {selectedVariant ? (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-border bg-muted/40">
                <div className="min-w-0">
                  <p className="font-medium truncate">
                    {selectedVariant.title}
                    {selectedVariant.sku ? ` (${selectedVariant.sku})` : ""}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {Number(selectedVariant.price).toFixed(2)} AZN
                    {selectedVariant.available !== null
                      ? ` · Avail: ${selectedVariant.available}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVariant(null);
                    priceTouchedRef.current = false;
                    setAgreedPrice("");
                  }}
                  className="px-2 py-1 rounded border border-border hover:bg-muted text-muted-foreground shrink-0"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  id="deposit-variant-search"
                  name="variant_search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (results.length === 1) handleSelectVariant(results[0]);
                    }
                  }}
                  placeholder="Search by SKU, barcode, or product title…"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
                />
                {searching && (
                  <p role="status" className="text-[11px] text-muted-foreground">
                    Searching variants…
                  </p>
                )}
                {lookupError && (
                  <p role="alert" className="p-2 rounded bg-destructive/10 text-destructive">
                    {lookupError}
                  </p>
                )}
                {!searching && !lookupError && searchQuery.trim() !== "" && results.length === 0 && (
                  <p className="text-[11px] text-muted-foreground">No matching variants found.</p>
                )}
                {results.length > 0 && (
                  <ul
                    role="listbox"
                    aria-label="Matching variants"
                    className="max-h-40 overflow-y-auto rounded border border-border divide-y divide-border bg-background"
                  >
                    {results.map((item) => (
                      <li key={item.variant_id}>
                        <button
                          type="button"
                          onClick={() => handleSelectVariant(item)}
                          className="w-full text-left px-2.5 py-1.5 hover:bg-muted/60 flex items-center justify-between gap-2"
                        >
                          <span className="truncate">
                            {item.title}
                            {item.sku ? ` (${item.sku})` : ""}
                          </span>
                          <span className="shrink-0 font-mono text-muted-foreground">
                            {Number(item.price).toFixed(2)} AZN
                            {item.available !== null ? ` · ${item.available} avail` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="deposit-customer-name" className="font-semibold block mb-1">
                Customer Name
              </label>
              <input
                id="deposit-customer-name"
                name="customer_name"
                type="text"
                autoComplete="name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Full name"
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
                required
              />
            </div>
            <div>
              <label htmlFor="deposit-customer-phone" className="font-semibold block mb-1">
                Customer Phone
              </label>
              <input
                id="deposit-customer-phone"
                name="customer_phone"
                type="tel"
                autoComplete="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+994..."
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="deposit-quantity" className="font-semibold block mb-1">
                Quantity
              </label>
              <input
                id="deposit-quantity"
                name="quantity"
                type="number"
                min="1"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
                required
              />
            </div>
            <div>
              <label htmlFor="deposit-agreed-price" className="font-semibold block mb-1">
                Agreed Price (AZN)
              </label>
              <input
                id="deposit-agreed-price"
                name="agreed_price"
                type="number"
                step="0.01"
                min="0"
                value={agreedPrice}
                onChange={(e) => {
                  priceTouchedRef.current = true;
                  setAgreedPrice(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
                required
              />
            </div>
            <div>
              <label htmlFor="deposit-paid-amount" className="font-semibold block mb-1">
                Deposit Paid (AZN)
              </label>
              <input
                id="deposit-paid-amount"
                name="paid_amount"
                type="number"
                step="0.01"
                min="0"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="deposit-expires-at" className="font-semibold block mb-1">
                Expiry Date (Optional)
              </label>
              <input
                id="deposit-expires-at"
                name="expires_at"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
              />
            </div>
            <div>
              <label htmlFor="deposit-notes" className="font-semibold block mb-1">
                Notes (Optional)
              </label>
              <input
                id="deposit-notes"
                name="notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Counter note"
                className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-3 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded bg-primary text-primary-foreground hover:bg-primary/90 font-semibold disabled:opacity-50"
            >
              {saving ? "Creating…" : "Create Deposit (< 1 min)"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
