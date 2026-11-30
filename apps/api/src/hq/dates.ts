// Date helpers for HQ. All calendar dates are YYYY-MM-DD strings in the HQ timezone.
export const DAY_MS = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const isDateOnly = (value: string): boolean => DATE_ONLY.test(value);

export function validTimezone(timezone: string): boolean {
  try { new Intl.DateTimeFormat('en-CA', { timeZone: timezone }); return true; } catch { return false; }
}

export function dateInTz(value: Date | string, timezone: string): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Normalizes a stored deadline (date-only string, ISO timestamp or Date) to YYYY-MM-DD in the HQ timezone. */
export function normalizeDeadline(value: Date | string | null | undefined, timezone: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && isDateOnly(value)) return value;
  return dateInTz(value, timezone);
}

const utcDay = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));

export const daysBetween = (from: string, to: string): number => Math.round((utcDay(to) - utcDay(from)) / DAY_MS);

export function addDays(date: string, days: number): string {
  return new Date(utcDay(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  const weekday = new Date(utcDay(date)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

export const formatDayMonth = (date: string): string => `${date.slice(8, 10)}.${date.slice(5, 7)}`;

export const wholeDaysSince = (from: string | Date, now: Date): number => {
  const start = from instanceof Date ? from.getTime() : Date.parse(from);
  return Number.isNaN(start) ? 0 : Math.max(0, Math.floor((now.getTime() - start) / DAY_MS));
};

/** Russian plural form: forms = [one, few, many] e.g. ['раз', 'раза', 'раз']. */
export function plural(count: number, forms: readonly [string, string, string]): string {
  const n = Math.abs(count) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

export const MONTHS_RU = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'] as const;

/** ISO 8601 week of `date`: { year, week } (week year may differ from the calendar year around New Year). */
export function isoWeek(date: string): { year: number; week: number } {
  const thursday = addDays(weekStart(date), 3);
  const year = Number(thursday.slice(0, 4));
  return { year, week: Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1 };
}
