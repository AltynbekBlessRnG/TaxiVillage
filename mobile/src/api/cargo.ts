import { themedList, themed } from '../theme/colors';
import { apiClient } from './client';
import { t } from '../i18n';

export type CargoVehicle = 'ANY' | 'PICKUP' | 'GAZELLE' | 'TRUCK';
export type CargoOrderStatus = 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELED';

export const CARGO_VEHICLE_LABELS: Record<CargoVehicle, string> = themed(() => ({
  ANY: t("Любая"),
  PICKUP: t("Легковая, пикап"),
  GAZELLE: t("Газель"),
  TRUCK: t("Грузовик"),
}));

export const CARGO_STATUS_LABELS: Record<CargoOrderStatus, string> = themed(() => ({
  OPEN: t("Ждём предложения водителей"),
  ASSIGNED: t("Водитель едет к вам"),
  IN_PROGRESS: t("Груз в пути"),
  COMPLETED: t("Перевозка завершена"),
  CANCELED: t("Отменено"),
}));

export type CargoDriver = {
  id: string;
  fullName: string | null;
  rating: number;
  documentsVerified: boolean;
  cargoVehicle: CargoVehicle | null;
  car: { make: string; model: string; color: string; plateNumber: string } | null;
  user?: { phone: string };
};

export type CargoOffer = {
  id: string;
  price: string;
  comment: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  createdAt: string;
  driver?: CargoDriver;
};

export type CargoOrder = {
  id: string;
  createdAt: string;
  status: CargoOrderStatus;
  expired?: boolean;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffAddress: string;
  dropoffLat: number | null;
  dropoffLng: number | null;
  description: string;
  vehicle: CargoVehicle;
  loaders: number;
  scheduledAt: string | null;
  price: string;
  finalPrice: string | null;
  driver?: CargoDriver | null;
  offers?: CargoOffer[];
  passenger?: { fullName: string | null; user: { phone: string } };
  /** On the driver's board. */
  myOffer?: CargoOffer | null;
  distanceKm?: number | null;
  otherOffers?: number;
  _count?: { offers: number };
};

// Non-breaking spaces, so "6 000 ₸" never wraps in the middle.
const NBSP = '\u00a0';
export const tenge = (value: string | number | null | undefined) =>
  `${Math.round(Number(value || 0))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₸`;

const MONTHS = themedList(() => ([t("янв"), t("фев"), t("мар"), t("апр"), t("мая"), t("июн"), t("июл"), t("авг"), t("сен"), t("окт"), t("ноя"), t("дек")]));

/** "Сейчас" or "сегодня в 14:00" / "25 ноя в 09:30". */
export const cargoWhen = (scheduledAt: string | null) => {
  if (!scheduledAt) {
    return t("Как можно скорее");
  }
  const date = new Date(scheduledAt);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  if (date.toDateString() === today.toDateString()) return t("Сегодня в {0}", [time]);
  if (date.toDateString() === tomorrow.toDateString()) return t("Завтра в {0}", [time]);
  return t("{0} {1} в {2}", [date.getDate(), MONTHS[date.getMonth()], time]);
};

export const loadersLabel = (count: number) =>
  count <= 0 ? t("Без грузчиков") : count === 1 ? t("1 грузчик") : t("{0} грузчика", [count]);

export const apiErrorText = (error: any, fallback: string) => {
  const message = error?.response?.data?.message || error?.message || fallback;
  return Array.isArray(message) ? message.join(', ') : String(message);
};

export const cargoApi = {
  create: (body: {
    pickupAddress: string;
    pickupLat?: number;
    pickupLng?: number;
    dropoffAddress: string;
    dropoffLat?: number;
    dropoffLng?: number;
    description: string;
    vehicle: CargoVehicle;
    loaders: number;
    scheduledAt?: string;
    price: number;
  }) => apiClient.post<CargoOrder>('/cargo-orders', body).then((res) => res.data),
  mine: () =>
    apiClient
      .get<{ active: CargoOrder | null; history: CargoOrder[] }>('/cargo-orders/my')
      .then((res) => res.data),
  get: (id: string) => apiClient.get<CargoOrder>(`/cargo-orders/${id}`).then((res) => res.data),
  accept: (id: string, offerId: string) =>
    apiClient.post<CargoOrder>(`/cargo-orders/${id}/offers/${offerId}/accept`).then((res) => res.data),
  cancel: (id: string) => apiClient.post<CargoOrder>(`/cargo-orders/${id}/cancel`).then((res) => res.data),

  board: () => apiClient.get<CargoOrder[]>('/cargo-orders/driver/open').then((res) => res.data),
  active: () => apiClient.get<CargoOrder | null>('/cargo-orders/driver/active').then((res) => res.data || null),
  offer: (id: string, price: number, comment?: string) =>
    apiClient.post(`/cargo-orders/driver/${id}/offer`, { price, comment }).then((res) => res.data),
  withdraw: (id: string) => apiClient.post(`/cargo-orders/driver/${id}/withdraw`).then((res) => res.data),
  start: (id: string) => apiClient.post(`/cargo-orders/driver/${id}/start`).then((res) => res.data),
  complete: (id: string) => apiClient.post(`/cargo-orders/driver/${id}/complete`).then((res) => res.data),
  driverCancel: (id: string) => apiClient.post(`/cargo-orders/driver/${id}/cancel`).then((res) => res.data),
};
