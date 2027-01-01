import { lazy, Suspense } from "react";
import type { RowAction } from "./RowActionsSheet";

// The sheet brings Radix Dialog; pages that show it only on phones (or only for rows with steps) load it on demand.
const Sheet = lazy(() => import("./RowActionsSheet").then((m) => ({ default: m.RowActionsSheet })));

/** RowActionsSheet, loaded when first shown; a 44 px spacer holds its place meanwhile. */
export function LazyRowActions(props: { title: string; actions: RowAction[]; className?: string }) {
  return (
    <Suspense fallback={<span className="inline-block size-11 shrink-0" aria-hidden="true" />}>
      <Sheet {...props} />
    </Suspense>
  );
}
