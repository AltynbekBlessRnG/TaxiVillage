import { themedList } from '../theme/colors';
import { t, dateLocale } from '../i18n';
// Trips start and end around Usharal, so its own district and the usual
// destinations come first; the rest of the country follows.
export const INTERCITY_CITIES = [
  'Ушарал',
  'Алматы',
  'Талдыкорган',
  'Алаколь',
  'Достык',
  'Аягоз',
  'Кабанбай',
  'Коктума',
  'Астана',
  'Шымкент',
  'Караганда',
  'Тараз',
  'Конаев',
  'Капчагай',
  'Семей',
  'Павлодар',
  'Усть-Каменогорск',
  'Кызылорда',
  'Туркестан',
  'Актау',
  'Актобе',
  'Атырау',
  'Костанай',
  'Кокшетау',
  'Петропавловск',
  'Уральск',
  'Жезказган',
  'Балхаш',
  'Сарыагаш',
] as const;

const weekdayFormatter = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'short',
});

const dateLabelFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
});

const dateValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const buildIntercityDateOptions = (days = 10) =>
  Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + index);
    const shortWeekday = weekdayFormatter.format(date).replace('.', '');
    return {
      value: dateValue(date),
      label: `${dateLabelFormatter.format(date)} • ${shortWeekday}`,
    };
  });

export const INTERCITY_TIME_OPTIONS = [
  '06:00',
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
  '21:00',
  '22:00',
  '23:00',
] as const;

export const formatIntercityDateTime = (isoLike?: string | null) => {
  if (!isoLike) {
    return t("Не указано");
  }
  const parsed = new Date(isoLike);
  if (Number.isNaN(parsed.getTime())) {
    return isoLike;
  }
  return parsed.toLocaleString(dateLocale(), {
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * When the trip leaves. A "leave when full" trip names its time as the
 * earliest one, so nobody plans around it as exact.
 */
export const formatTripDeparture = (isoLike?: string | null, departWhenFull?: boolean) =>
  departWhenFull
    ? t("По заполнению, не раньше {0}", [formatIntercityDateTime(isoLike)])
    : formatIntercityDateTime(isoLike);

/** "Отмен за 3 месяца: 2", or nothing for a clean record. */
export const formatCancelRecord = (count?: number | null) => {
  const n = Number(count || 0);
  return n > 0 ? t("Отмен за 3 месяца: {0}", [n]) : null;
};

export const composeIntercityDepartureAt = (date: string, time: string) => {
  const parsed = new Date(`${date}T${time || '00:00'}`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(t("Укажите корректные дату и время"));
  }
  return parsed.toISOString();
};

const MONTHS = themedList(() => ([t("янв"), t("фев"), t("мар"), t("апр"), t("мая"), t("июн"), t("июл"), t("авг"), t("сен"), t("окт"), t("ноя"), t("дек")]));
const WEEKDAYS = themedList(() => ([t("вс"), t("пн"), t("вт"), t("ср"), t("чт"), t("пт"), t("сб")]));

/** A departure as a big clock time and a short day: "09:00" and "25 ноя, ср". */
export const splitIntercityDeparture = (isoLike?: string | null) => {
  const parsed = isoLike ? new Date(isoLike) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return { time: '—', day: '' };
  }
  return {
    time: parsed.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    day: `${parsed.getDate()} ${MONTHS[parsed.getMonth()]}, ${WEEKDAYS[parsed.getDay()]}`,
  };
};

/** "Toyota Camry, белый": the trip's own car, else the driver's. */
export const formatTripCar = (trip: any) => {
  const own = trip?.carMake || trip?.carModel;
  const make = own ? trip.carMake : trip?.driver?.car?.make;
  const model = own ? trip.carModel : trip?.driver?.car?.model;
  const color = own ? trip.carColor : trip?.driver?.car?.color;
  const name = [make, model].filter(Boolean).join(' ');
  return [name, color ? String(color).toLowerCase() : ''].filter(Boolean).join(', ');
};
