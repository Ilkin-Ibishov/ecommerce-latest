import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { apiFetch, apiJson } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { StarInput } from "./StarInput";

type Eligibility = "ok" | "already_reviewed" | "no_delivered_order";
type CheckState = "checking" | "failed" | Eligibility;

/**
 * S12d: the review form shows only when `GET /products/:id/comments/eligibility` says `ok` (a delivered order of
 * the product and no review yet, S12a). A guest is asked to sign in; a signed-in customer who cannot review is told
 * why instead of getting a form that the API would refuse.
 */
/** `userId` is the signed-in customer (null for a guest); a different account checks again. */
export function ReviewForm({ productId, userId, onSignIn }: { productId: string; userId: string | null; onSignIn: () => void }) {
  const signedIn = userId !== null;
  const { t } = useI18n();
  const [check, setCheck] = useState<CheckState>("checking");
  const [text, setText] = useState("");
  const [rating, setRating] = useState(0);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");

  useEffect(() => {
    setStatus("idle");
    if (!signedIn) return;
    let live = true;
    setCheck("checking");
    apiJson<{ status: Eligibility }>(`/products/${productId}/comments/eligibility`, { auth: "user" })
      .then((res) => { if (live) setCheck(res.status); })
      .catch(() => { if (live) setCheck("failed"); });
    return () => { live = false; };
  }, [productId, userId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setStatus("idle");
    try {
      const res = await apiFetch(`/products/${productId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        auth: "user",
        body: JSON.stringify({ content: text.trim(), rating: rating || undefined }),
      });
      if (res.ok) { setText(""); setRating(0); setStatus("success"); }
      else if (res.status === 409) setCheck("already_reviewed");
      else if (res.status === 403 && (await res.json().catch(() => null))?.error === "review_not_eligible") setCheck("no_delivered_order");
      else setStatus("error");
    } catch {
      setStatus("error");
    }
    setSending(false);
  };

  const box = "mb-8 bg-secondary/40 rounded-xl p-4 space-y-3";
  // Always mounted, so a screen reader reads the success message when it appears.
  const live = (
    <p role="status" className={status === "success" ? `${box} text-sm text-green-600 font-medium` : "sr-only"}>
      {status === "success" ? t("ProductDetail.reviewSuccess") : ""}
    </p>
  );
  function body() {
    if (!signedIn) {
      return (
        <div className={box}>
          <p className="text-sm font-medium">{t("ProductDetail.writeReview")}</p>
          <p className="text-xs text-muted-foreground">
            <button type="button" onClick={onSignIn} className="text-brand underline">{t("ProductDetail.signInToReview")}</button> {t("ProductDetail.signInToReviewSuffix")}
          </p>
        </div>
      );
    }
    if (check === "checking") return null;
    if (check !== "ok") {
      const key = check === "already_reviewed" ? "ProductDetail.reviewAlreadyDone"
        : check === "no_delivered_order" ? "ProductDetail.reviewNeedsDelivery" : "ProductDetail.reviewCheckFailed";
      return <p className={`${box} text-sm text-muted-foreground`}>{t(key)}</p>;
    }
    return (
      <form onSubmit={submit} className={box}>
        <p className="text-sm font-medium">{t("ProductDetail.writeReview")}</p>
        <div>
          <p className="text-xs text-muted-foreground mb-1">{t("ProductDetail.ratingLabel")}</p>
          <StarInput value={rating} onChange={setRating} />
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t("ProductDetail.reviewPlaceholder")}
          aria-label={t("ProductDetail.writeReview")} rows={3} maxLength={2000}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none" />
        {status === "error" && <p className="text-xs text-destructive" role="alert">{t("ProductDetail.reviewError")}</p>}
        <button type="submit" disabled={sending || !text.trim()}
          className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
          <Send size={14} />
          {sending ? t("ProductDetail.submittingReview") : t("ProductDetail.submitReview")}
        </button>
      </form>
    );
  }

  return <>{live}{status === "success" ? null : body()}</>;
}
