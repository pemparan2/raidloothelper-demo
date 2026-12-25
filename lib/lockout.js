// Reinicio semanal por región, en UTC: [día de la semana (0 = domingo), hora].
const RESET = { us: [2, 15], eu: [3, 4], kr: [3, 23], tw: [3, 23] };
const WEEK = 7 * 24 * 3600 * 1000;

/** Lockout semanal que contiene a `date`. */
export function lockoutOf(date, region = 'us') {
  const [day, hour] = RESET[region] ?? RESET.us;
  const d = new Date(date);
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() - day + 7) % 7), hour));
  if (start > d) start.setTime(start.getTime() - WEEK);
  return { id: start.toISOString().slice(0, 10), start: start.toISOString(), end: new Date(start.getTime() + WEEK).toISOString() };
}
