import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { apiFetch, apiJson } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { fill } from "../browse/layout";
import { StarInput } from "./StarInput";

const MAX = 2000;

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

  const box = "rounded-2xl bg-muted p-4 md:p-5 space-y-3";
  // Always mounted, so a screen reader reads the success message when it appears.
  const live = (
    <p role="status" className={status === "success" ? "d-pop rounded-2xl bg-success/10 p-4 text-[15px] font-medium text-success md:p-5" : "sr-only"}>
      {status === "success" ? t("ProductDetail.reviewSuccess") : ""}
    </p>
  );
  function body() {
    if (!signedIn) {
      return (
        <div className={box}>
          <p className="text-[15px] font-semibold">{t("ProductDetail.writeReview")}</p>
          <p className="text-sm text-text-2">
            <button type="button" onClick={onSignIn} className="font-medium text-foreground underline underline-offset-4 hover:decoration-2">{t("ProductDetail.signInToReview")}</button> {t("ProductDetail.signInToReviewSuffix")}
          </p>
        </div>
      );
    }
    if (check === "checking") return null;
    if (check !== "ok") {
      const key = check === "already_reviewed" ? "ProductDetail.reviewAlreadyDone"
        : check === "no_delivered_order" ? "ProductDetail.reviewNeedsDelivery" : "ProductDetail.reviewCheckFailed";
      return <p className={cn(box, "text-sm leading-relaxed text-text-2")}>{t(key)}</p>;
    }
    return (
      <form onSubmit={submit} className={cn(box, "d-rise space-y-4")}>
        <p className="text-[15px] font-semibold">{t("ProductDetail.writeReview")}</p>
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t("StoreBrowse.reviews.rate")}</p>
          <StarInput value={rating} onChange={setRating} />
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">{t("StoreBrowse.reviews.yourReview")}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t("ProductDetail.reviewPlaceholder")}
            aria-label={t("ProductDetail.writeReview")} rows={4} maxLength={MAX}
            className="block w-full resize-none rounded-xl border border-input bg-background p-3 text-[15px] leading-relaxed transition-colors focus:border-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30" />
          <span className="block text-xs tabular-nums text-muted-foreground">{fill(t("StoreBrowse.reviews.chars"), { count: text.length, max: MAX })}</span>
        </label>
        {status === "error" && <p className="text-sm text-destructive" role="alert">{t("ProductDetail.reviewError")}</p>}
        <button type="submit" disabled={sending || !text.trim()}
          className="d-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-foreground px-6 text-[15px] font-semibold text-background transition-opacity disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-auto">
          <Send size={16} aria-hidden />
          {sending ? t("ProductDetail.submittingReview") : t("ProductDetail.submitReview")}
        </button>
      </form>
    );
  }

  return <>{live}{status === "success" ? null : body()}</>;
}
