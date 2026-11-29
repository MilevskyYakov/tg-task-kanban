// Direction matrix: cells, signals, idle days.
import type { HqDirection, HqDirectionSignalKind, HqTaskState } from './contract.js';
import { wholeDaysSince } from './dates.js';
import { STALL_QUIET_DAYS } from './picks.js';
import { NO_DIRECTION_ID, NO_DIRECTION_NAME, type DTask, type RuleDirection } from './types.js';

const STATE_RANK: Record<HqTaskState, number> = { stalled: 0, in_progress: 1, planned: 2, waiting: 3, done: 4 };

export function directionIdle(tasks: readonly DTask[], now: Date): Map<string, number | null> {
  const latest = new Map<string, number>();
  for (const task of tasks) {
    if (!task.directionId || task.lastEventMs === null) continue;
    latest.set(task.directionId, Math.max(latest.get(task.directionId) ?? 0, task.lastEventMs));
  }
  const idle = new Map<string, number | null>();
  for (const task of tasks) if (task.directionId) idle.set(task.directionId, latest.has(task.directionId) ? wholeDaysSince(new Date(latest.get(task.directionId)!), now) : null);
  return idle;
}

function signalFor(tasks: readonly DTask[], idle: number | null, today: string): { kind: HqDirectionSignalKind; text: string } {
  const open = tasks.filter((task) => task.state !== 'done');
  const dueMine = open.filter((task) => task.layer === 'mine' && task.deadline !== null && task.deadline <= today);
  if (dueMine.length) {
    const overdue = dueMine.filter((task) => task.overdueDays > 0).length;
    const todayCount = dueMine.length - overdue;
    return { kind: 'due', text: [overdue ? `просрочено ${overdue}` : '', todayCount ? `сегодня ${todayCount}` : ''].filter(Boolean).join(', ') };
  }
  const stalled = open.filter((task) => task.state === 'stalled').length;
  if (stalled) return { kind: 'stalled', text: `${stalled} зависло` };
  const waitingDays = open.filter((task) => task.state === 'waiting').reduce<number | null>((max, task) => Math.max(max ?? 0, task.daysWithoutMovement), null);
  if (waitingDays !== null) return { kind: 'waiting', text: `ждём ${waitingDays} дн.` };
  if (idle !== null && idle >= STALL_QUIET_DAYS) return { kind: 'quiet', text: `тишина ${idle} дн.` };
  if (!open.length) return { kind: 'empty', text: 'нет задач' };
  return { kind: 'ok', text: 'в порядке' };
}

export function buildDirections(directions: readonly RuleDirection[], tasks: readonly DTask[], today: string, now: Date, weekStartDate: string, completedDate: (task: DTask) => string | null): HqDirection[] {
  const idle = directionIdle(tasks, now);
  const visible = directions.filter((direction) => direction.status !== 'hidden');
  const entries = [...visible.map((direction) => ({ direction, id: direction.id, name: direction.name })),
    ...(tasks.some((task) => task.directionId === NO_DIRECTION_ID) ? [{ direction: null, id: NO_DIRECTION_ID, name: NO_DIRECTION_NAME }] : [])];
  const built = entries.map(({ direction, id, name }): HqDirection => {
    const status = direction?.status === 'paused' || direction?.status === 'future' ? direction.status : 'active';
    if (status !== 'active') return { id, name, status, currentPage: direction?.currentPage ?? null, nextStep: direction?.nextStep ?? null, cells: [], signal: { kind: 'ok', text: '' }, daysWithoutMovement: null };
    const own = tasks.filter((task) => task.directionId === id);
    const days = idle.get(id) ?? null;
    const cells = own
      .filter((task) => task.layer !== 'unowned' && (task.state !== 'done' || (completedDate(task) ?? '') >= weekStartDate))
      .sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state])
      .map((task) => ({ taskId: task.id, boardId: task.boardId, state: task.state }));
    return { id, name, status, currentPage: direction?.currentPage ?? null, nextStep: direction?.nextStep ?? null, cells, signal: signalFor(own, days, today), daysWithoutMovement: days };
  });
  return [...built.filter((item) => item.status === 'active'), ...built.filter((item) => item.status !== 'active')];
}
