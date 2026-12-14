/**
 * Design D skeletons for the account: the whole page (nav and orders), the order list alone, or a pair of
 * fields. Callers show them only after 300 ms of loading (useDelayedFlag).
 */
export function AccountSkeleton({ variant }: { variant: "page" | "orders" | "fields" }) {
  const orders = (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex flex-col gap-3 border-b border-border py-5">
          <span className="d-skeleton h-5 w-1/3 rounded-md" />
          <span className="d-skeleton h-4 w-1/4 rounded-md" />
          <span className="d-skeleton h-1.5 w-full rounded-full" />
          <span className="d-skeleton h-10 w-36 rounded-[10px]" />
        </div>
      ))}
    </div>
  );

  if (variant === "orders") return orders;

  if (variant === "fields") {
    return (
      <div className="flex flex-col gap-5" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <span className="d-skeleton h-3 w-24 rounded-md" />
            <span className="d-skeleton h-6 w-2/3 rounded-md" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-[1296px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14 lg:px-8 lg:py-10" aria-hidden="true">
      <div className="flex flex-col gap-3">
        <span className="d-skeleton h-8 w-40 rounded-md" />
        <span className="d-skeleton h-4 w-28 rounded-md" />
        <span className="d-skeleton mt-3 h-10 w-full rounded-[10px]" />
      </div>
      <div className="flex flex-col gap-4">
        <span className="d-skeleton h-9 w-48 rounded-md" />
        {orders}
      </div>
    </div>
  );
}
