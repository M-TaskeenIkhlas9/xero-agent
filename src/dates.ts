// Small date helpers that work on YYYY-MM-DD strings in UTC, so results never
// depend on the server's time zone.

export function toDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function parseDay(s: string): Date {
  return new Date(`${s.slice(0, 10)}T00:00:00Z`);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return toDay(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);
}

/** First and last day of the month that ended before `day`. */
export function lastCompleteMonth(day: string): { from: string; to: string } {
  const d = parseDay(day);
  const firstOfThis = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const to = new Date(firstOfThis.getTime() - 86_400_000);
  const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  return { from: toDay(from), to: toDay(to) };
}

/** Start of the UK tax month (runs 6th to 5th) that contains `day`. */
export function taxMonthStart(day: string): string {
  const d = parseDay(day);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const start = d.getUTCDate() >= 6 ? new Date(Date.UTC(y, m, 6)) : new Date(Date.UTC(y, m - 1, 6));
  return toDay(start);
}

export function money(n: number): string {
  return `${n < 0 ? "-" : ""}£${Math.round(Math.abs(n)).toLocaleString("en-GB")}`;
}
