import { STATUS_KEY_MAP } from "./constants";

export function getStatusLabelFactory(t: (key: string) => string) {
  return (status: string) => {
    const key = STATUS_KEY_MAP[status];
    return key ? t(`Admin.OrderDetail.${key}`) : status;
  };
}
