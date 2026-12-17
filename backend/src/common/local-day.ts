/** Kazakhstan uses UTC+5 year-round. Keep reporting independent of the server timezone. */
const LOCAL_OFFSET_MS = 5 * 60 * 60 * 1000;

export function localDay(at: Date) {
  return new Date(at.getTime() + LOCAL_OFFSET_MS).toISOString().slice(0, 10);
}

/** Local midnight of the day (or of that week's Monday) as a UTC instant. */
export function localDayStart(at: Date, startOfWeek = false) {
  const local = new Date(at.getTime() + LOCAL_OFFSET_MS);
  const back = startOfWeek ? (local.getUTCDay() + 6) % 7 : 0;
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back) -
      LOCAL_OFFSET_MS,
  );
}
