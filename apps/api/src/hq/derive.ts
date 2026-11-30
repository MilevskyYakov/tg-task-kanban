// Per-task derivation: states, overdue, reschedules, movement, parent links.
import type { HqLayer, HqTaskState } from './contract.js';
import { daysBetween, plural, wholeDaysSince } from './dates.js';
import { checkReason } from './routine.js';
import { NO_DIRECTION_ID, NO_DIRECTION_NAME, type DTask, type RuleConfig, type RuleDirection, type RuleEvent, type RuleInput, type RuleTask } from './types.js';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const RESCHEDULE_LIMIT = 2;

export function parentIdFrom(description: string | null, known: ReadonlySet<string>, selfId: string): string | null {
  if (!description) return null;
  const labeled = [...description.matchAll(/Родитель\s*:\s*(\S+)/gi)].map((match) => match[1]);
  const urls = description.match(/https?:\/\/[^\s)>\]]+/gi) ?? [];
  for (const token of [...labeled, ...urls]) {
    for (const found of token.match(UUID) ?? []) {
      const id = found.toLowerCase();
      if (id !== selfId && known.has(id)) return id;
    }
  }
  return null;
}

/** parent links with cycles removed */
export function parentLinks(tasks: readonly RuleTask[]): Map<string, string> {
  const known = new Set(tasks.map((task) => task.id));
  const raw = new Map<string, string>();
  for (const task of tasks) { const parent = parentIdFrom(task.description, known, task.id); if (parent) raw.set(task.id, parent); }
  const links = new Map<string, string>();
  for (const [child, parent] of raw) {
    let cursor: string | undefined = parent; let steps = 0; let cyclic = false;
    while (cursor && steps++ <= raw.size) { if (cursor === child) { cyclic = true; break; } cursor = raw.get(cursor); }
    if (!cyclic) links.set(child, parent);
  }
  return links;
}

export const countReschedules = (events: readonly RuleEvent[]): number =>
  events.filter((event) => event.action === 'updated' && event.before?.deadline && event.after?.deadline && event.after.deadline > event.before.deadline).length;

const inProgressSince = (events: readonly RuleEvent[]): string | null => {
  const entering = events.filter((event) => event.after?.status === 'in_progress' && event.before?.status !== 'in_progress');
  return entering.reduce<string | null>((latest, event) => (!latest || event.at > latest ? event.at : latest), null);
};

export const overdueDaysOf = (deadline: string | null, status: string, today: string): number =>
  deadline && status !== 'done' ? Math.max(0, daysBetween(deadline, today)) : 0;

export const reschedulesText = (count: number) => `перенесено ${count} ${plural(count, ['раз', 'раза', 'раз'])}`;

export function baseReasons(task: Pick<DTask, 'status' | 'deadline' | 'overdueDays' | 'reschedules' | 'state' | 'daysWithoutMovement' | 'importance' | 'urgency'>, today: string): string[] {
  const reasons: string[] = [];
  if (task.status !== 'done' && task.deadline) {
    if (task.overdueDays > 0) reasons.push(`просрочено ${task.overdueDays} дн.`);
    else if (task.deadline === today) reasons.push('срок сегодня');
  }
  if (task.reschedules > 0) reasons.push(reschedulesText(task.reschedules));
  if (task.state === 'stalled' && task.daysWithoutMovement > 0) reasons.push(`${task.daysWithoutMovement} дн. без движения`);
  if (task.status !== 'done' && task.importance && task.urgency) reasons.push('важно и срочно');
  return reasons;
}

export function directionIndex(directions: readonly RuleDirection[]): Map<string, RuleDirection> {
  const index = new Map<string, RuleDirection>();
  for (const direction of directions) for (const project of direction.projects) {
    const key = project.trim().toLowerCase();
    if (!index.has(key)) index.set(key, direction);
  }
  return index;
}

const maxMs = (values: readonly (number | null)[]) => values.reduce<number | null>((max, value) => (value !== null && (max === null || value > max) ? value : max), null);

export function deriveTasks(input: RuleInput, today: string): DTask[] {
  const { tasks, events, config, now } = input;
  const byTask = new Map<string, RuleEvent[]>();
  for (const event of events) byTask.set(event.taskId, [...(byTask.get(event.taskId) ?? []), event]);
  const links = parentLinks(tasks);
  const children = new Map<string, string[]>();
  for (const [child, parent] of links) children.set(parent, [...(children.get(parent) ?? []), child]);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const index = directionIndex(input.directions);

  const ownMs = (task: RuleTask) => maxMs((byTask.get(task.id) ?? []).map((event) => Date.parse(event.at)));
  const movementMs = (id: string, seen = new Set<string>()): number | null => {
    if (seen.has(id)) return null;
    seen.add(id);
    const task = taskById.get(id);
    const own = task ? (ownMs(task) ?? Date.parse(task.createdAt)) : null;
    return maxMs([Number.isNaN(own) ? null : own, ...(children.get(id) ?? []).map((child) => movementMs(child, seen))]);
  };

  const result: DTask[] = [];
  for (const task of tasks) {
    const direction = task.projectName ? index.get(task.projectName.trim().toLowerCase()) ?? null : null;
    const layer: HqLayer | null = task.assigneeId === config.ownerId ? 'mine' : task.assigneeId === null ? 'unowned' : direction ? 'waiting' : null;
    if (!layer) continue;
    const taskEvents = byTask.get(task.id) ?? [];
    const lastMs = movementMs(task.id);
    const daysWithoutMovement = lastMs === null ? 0 : wholeDaysSince(new Date(lastMs), now);
    const reschedules = countReschedules(taskEvents);
    const stalled = layer === 'mine' && task.status === 'in_progress' && (daysWithoutMovement > config.stallDays || reschedules >= RESCHEDULE_LIMIT);
    const state: HqTaskState = task.status === 'done' ? 'done' : stalled ? 'stalled'
      : task.status === 'waiting' || layer === 'waiting' ? 'waiting' : task.status === 'in_progress' ? 'in_progress' : 'planned';
    const blocker = task.blockedByTaskId ? taskById.get(task.blockedByTaskId) : undefined;
    const overdueDays = overdueDaysOf(task.deadline, task.status, today);
    const partial = { status: task.status, deadline: task.deadline, overdueDays, reschedules, state, daysWithoutMovement, importance: task.importance, urgency: task.urgency };
    result.push({
      id: task.id, boardId: task.boardId, boardName: task.boardName, title: task.title, status: task.status, layer, state,
      directionId: direction?.id ?? (layer === 'waiting' ? null : NO_DIRECTION_ID), directionName: direction?.name ?? NO_DIRECTION_NAME,
      projectName: task.projectName, assigneeName: task.assigneeName, deadline: task.deadline, overdueDays, reschedules, daysWithoutMovement,
      inProgressSince: task.status === 'in_progress' ? inProgressSince(taskEvents) : null,
      issueUrl: task.issueUrl, parentId: links.get(task.id) ?? null, subtasks: null, version: task.version,
      recurring: Boolean(task.recurrenceId), waitReason: task.waitReason ?? null, waitCheckAt: task.waitCheckAt ?? null,
      reasons: [...baseReasons(partial, today), ...[checkReason({ status: task.status, waitCheckAt: task.waitCheckAt ?? null }, today)].filter((reason): reason is string => reason !== null)],
      importance: task.importance, urgency: task.urgency, createdAt: task.createdAt, completedAt: task.completedAt,
      blocked: Boolean(blocker && blocker.status !== 'done'), lastEventMs: lastMs
    });
  }
  return withSubtasks(result, tasks, links);
}

const byDeadlineThenCreated = (a: { deadline: string | null; createdAt: string; id: string }, b: { deadline: string | null; createdAt: string; id: string }) =>
  (a.deadline ?? '9999-99-99').localeCompare(b.deadline ?? '9999-99-99') || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
export { byDeadlineThenCreated };

function withSubtasks(derived: DTask[], raw: readonly RuleTask[], links: ReadonlyMap<string, string>): DTask[] {
  const reschedulesById = new Map(derived.map((task) => [task.id, task.reschedules]));
  const kids = new Map<string, RuleTask[]>();
  for (const task of raw) { const parent = links.get(task.id); if (parent) kids.set(parent, [...(kids.get(parent) ?? []), task]); }
  return derived.map((task) => {
    const list = kids.get(task.id);
    if (!list?.length) return task;
    const remaining = list.filter((kid) => kid.status !== 'done').sort(byDeadlineThenCreated)
      .map((kid) => ({ id: kid.id, boardId: kid.boardId, title: kid.title, deadline: kid.deadline, reschedules: reschedulesById.get(kid.id) ?? 0, done: false }));
    return { ...task, subtasks: { done: list.length - remaining.length, total: list.length, remaining } };
  });
}
