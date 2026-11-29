import { countLabel } from '../navigation';

const MONTHS_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const parts = (date: string): [number, number, number] => {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m, d];
};

export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Доброе утро';
  if (hour >= 12 && hour < 18) return 'Добрый день';
  return 'Добрый вечер';
}

export const ddmm = (date: string): string => {
  const [, m, d] = parts(date);
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
};

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function dayDiff(from: string, to: string): number {
  const [fy, fm, fd] = parts(from);
  const [ty, tm, td] = parts(to);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function longDate(date: string): string {
  const [y, m, d] = parts(date);
  const weekday = WEEKDAYS_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

export type Tone = 'danger' | 'warn' | 'muted';

/** Short label used next to a deadline: "30.11 сегодня", "01.12 завтра", "28.11". */
export function relativeDate(date: string, today: string): { text: string; tone: Tone } {
  const diff = dayDiff(today, date);
  if (diff < 0) return { text: ddmm(date), tone: 'danger' };
  if (diff === 0) return { text: `${ddmm(date)} сегодня`, tone: 'danger' };
  if (diff === 1) return { text: `${ddmm(date)} завтра`, tone: 'warn' };
  return { text: ddmm(date), tone: 'muted' };
}

export function dueLabel(deadline: string | null, overdueDays: number, today: string): { text: string; tone: Tone } {
  if (!deadline) return { text: 'без срока', tone: 'muted' };
  if (overdueDays > 0) return { text: `просрочено ${ddmm(deadline)}`, tone: 'danger' };
  const diff = dayDiff(today, deadline);
  if (diff === 0) return { text: `сегодня, ${ddmm(deadline)}`, tone: 'danger' };
  if (diff === 1) return { text: `завтра, ${ddmm(deadline)}`, tone: 'warn' };
  return { text: `срок ${ddmm(deadline)}`, tone: 'muted' };
}

export function relativeTime(iso: string, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${countLabel(Math.round(hours / 24), 'день', 'дня', 'дней')} назад`;
}

export function changeTime(iso: string, today: string): string {
  const date = new Date(iso);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const diff = dayDiff(day, today);
  if (diff === 0) return `сегодня, ${time}`;
  if (diff === 1) return `вчера, ${time}`;
  return `${ddmm(day)}, ${time}`;
}

export { countLabel };
