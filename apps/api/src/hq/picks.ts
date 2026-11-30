// Today / in-progress / next / now selection (spec: "Правила").
import { addDays, formatDayMonth } from './dates.js';
import { byDeadlineThenCreated } from './derive.js';
import type { DTask } from './types.js';

export const STALL_QUIET_DAYS = 7;
export const MAX_NEXT = 5;
const SOON_DAYS = 2;

export interface Candidate { task: DTask; tier: number; reason: string }

const open = (task: DTask) => task.state !== 'done';
const actionable = (task: DTask) => task.status === 'todo' || task.status === 'in_progress';
const dueNow = (task: DTask, today: string) => task.deadline !== null && task.deadline <= today;

const checkDue = (task: DTask, today: string) => task.status === 'waiting' && task.waitCheckAt !== null && task.waitCheckAt <= today;

/** Due today or overdue, plus waiting cards whose check date has come. */
export function todayList(mine: readonly DTask[], today: string): DTask[] {
  return mine.filter((task) => open(task) && (dueNow(task, today) || checkDue(task, today))).sort(byDeadlineThenCreated);
}

export function inProgressList(mine: readonly DTask[]): DTask[] {
  const rank = (task: DTask) => (task.state === 'stalled' ? 0 : 1);
  return mine.filter((task) => task.status === 'in_progress').sort((a, b) => rank(a) - rank(b) || byDeadlineThenCreated(a, b));
}

function tierOf(task: DTask, today: string, byId: ReadonlyMap<string, DTask>): { tier: number; reason: string } | null {
  if (task.deadline && task.deadline <= today) return { tier: 1, reason: task.overdueDays > 0 ? `просрочено ${task.overdueDays} дн.` : 'срок сегодня' };
  if (task.deadline && task.deadline <= addDays(today, SOON_DAYS)) {
    return { tier: 2, reason: task.deadline === addDays(today, 1) ? 'срок завтра' : `срок ${formatDayMonth(task.deadline)}` };
  }
  if (task.importance && task.urgency) return { tier: 3, reason: 'важно и срочно' };
  const parent = task.parentId ? byId.get(task.parentId) : undefined;
  if (parent && parent.status === 'in_progress') {
    const next = parent.subtasks?.remaining.find((sub) => byId.get(sub.id)?.status === 'todo');
    if (next?.id === task.id) return { tier: 4, reason: `следующий шаг: ${parent.title}` };
  }
  return null;
}

/** Ordered candidates for "Дальше": mine, todo, not blocked. */
export function candidates(mine: readonly DTask[], today: string, directionIdle: ReadonlyMap<string, number | null>): Candidate[] {
  const byId = new Map(mine.map((task) => [task.id, task]));
  const pool = mine.filter((task) => task.status === 'todo' && !task.blocked).sort(byDeadlineThenCreated);
  const found = new Map<string, Candidate>();
  for (const task of pool) {
    const tier = tierOf(task, today, byId);
    if (tier) found.set(task.id, { task, ...tier });
  }
  const idleSeen = new Set<string>();
  for (const task of pool) {
    const idle = task.directionId ? directionIdle.get(task.directionId) ?? null : null;
    if (found.has(task.id) || task.directionId === null || idle === null || idle < STALL_QUIET_DAYS || idleSeen.has(task.directionId)) continue;
    idleSeen.add(task.directionId);
    found.set(task.id, { task, tier: 5, reason: `направление стоит ${idle} дн.` });
  }
  return [...found.values()].sort((a, b) => a.tier - b.tier || byDeadlineThenCreated(a.task, b.task));
}

export interface NowPick { task: DTask; reason: string | null }

export function pickNow(mine: readonly DTask[], today: string, ranked: readonly Candidate[]): NowPick | null {
  const live = mine.filter((task) => actionable(task)).sort(byDeadlineThenCreated);
  const due = live.filter((task) => dueNow(task, today));
  const task = due.find((item) => item.status === 'in_progress') ?? due[0]
    ?? live.find((item) => item.status === 'in_progress');
  if (task) return { task, reason: null };
  return ranked[0] ? { task: ranked[0].task, reason: ranked[0].reason } : null;
}
