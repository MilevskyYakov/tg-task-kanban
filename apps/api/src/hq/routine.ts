// Recurring cards, the weekly ritual and the waiting list (spec: "Повторы, ритуал и ожидание").
import type { HqRitual } from './contract.js';
import type { DTask, RuleTask } from './types.js';

/**
 * Recurrence instances have no deadline in Taska: their occurrence day becomes the deadline,
 * and only the newest open instance of each series is kept so missed days do not pile up.
 */
export function normalizeRecurring(tasks: readonly RuleTask[]): RuleTask[] {
  const newestOpen = new Map<string, RuleTask>();
  for (const task of tasks) {
    if (!task.recurrenceId || task.status === 'done') continue;
    const seen = newestOpen.get(task.recurrenceId);
    if (!seen || (task.occurrenceDate ?? task.createdAt) > (seen.occurrenceDate ?? seen.createdAt)) newestOpen.set(task.recurrenceId, task);
  }
  return tasks
    .filter((task) => !task.recurrenceId || task.status === 'done' || newestOpen.get(task.recurrenceId)?.id === task.id)
    .map((task) => (task.recurrenceId && !task.deadline && task.occurrenceDate ? { ...task, deadline: task.occurrenceDate } : task));
}

const RITUALS: Record<string, HqRitual['kind']> = { 'план недели': 'plan', 'ретро недели': 'retro' };

export function pickRitual(mine: readonly DTask[], today: string): HqRitual | null {
  const due = mine
    .filter((task) => task.state !== 'done' && task.deadline !== null && task.deadline <= today && RITUALS[task.title.trim().toLowerCase()])
    // Retro comes before the plan: the plan is checked against the retro.
    .sort((a, b) => (RITUALS[b.title.trim().toLowerCase()] === 'retro' ? 1 : 0) - (RITUALS[a.title.trim().toLowerCase()] === 'retro' ? 1 : 0));
  const task = due[0];
  return task ? { kind: RITUALS[task.title.trim().toLowerCase()], title: task.title.trim(), taskId: task.id, boardId: task.boardId } : null;
}

/** Mine cards in status waiting: overdue checks first, then by check date, cards without a date last. */
export function waitingList(mine: readonly DTask[]): DTask[] {
  return mine
    .filter((task) => task.status === 'waiting')
    .sort((a, b) => (a.waitCheckAt ?? '9999-99-99').localeCompare(b.waitCheckAt ?? '9999-99-99') || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export const checkReason = (task: Pick<DTask, 'status' | 'waitCheckAt'>, today: string): string | null =>
  task.status === 'waiting' && task.waitCheckAt && task.waitCheckAt <= today ? (task.waitCheckAt < today ? 'пора проверить ответ' : 'проверить ответ сегодня') : null;
