import { STATUS_KEY_MAP } from "./constants";

/** A pickup order's ready step reads "ready for pickup" (#493, spec §4.2): it is never dispatched. */
export function getStatusLabelFactory(t: (key: string) => string, isPickup = false) {
  return (status: string) => {
    if (isPickup && (status === "ready_for_dispatch" || status === "courier_assigned")) {
      return t("Admin.OrderDetail.statusReadyForPickup");
    }
    const key = STATUS_KEY_MAP[status];
    return key ? t(`Admin.OrderDetail.${key}`) : status;
  };
}
