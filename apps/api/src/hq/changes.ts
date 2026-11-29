// "Изменилось со вчера": audit events of the last 24h by other people.
import type { HqChange } from './contract.js';
import { DAY_MS, formatDayMonth } from './dates.js';
import type { DTask, RuleEvent } from './types.js';

export const MAX_CHANGES = 10;
const STATUS_LABEL: Record<string, string> = { todo: 'в план', in_progress: 'в работу', waiting: 'в ожидание', done: 'готово' };

export function buildChanges(events: readonly RuleEvent[], tasks: readonly DTask[], ownerId: string, now: Date): HqChange[] {
  const byId = new Map(tasks.filter((task) => task.layer !== 'unowned' || task.directionId !== 'none').map((task) => [task.id, task]));
  const since = now.getTime() - DAY_MS;
  const changes: HqChange[] = [];
  for (const event of events) {
    const at = Date.parse(event.at);
    const task = byId.get(event.taskId);
    if (!task || event.actorId === ownerId || Number.isNaN(at) || at <= since || at > now.getTime()) continue;
    const text = describe(event, task.title, ownerId);
    if (text) changes.push({ at: event.at, kind: text.kind, text: text.text, actorName: event.actorName, taskId: task.id, boardId: task.boardId, directionName: task.directionName });
  }
  return changes.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_CHANGES);
}

function describe(event: RuleEvent, title: string, ownerId: string): { kind: HqChange['kind']; text: string } | null {
  const { before, after } = event;
  if (event.action === 'created') {
    return after?.assigneeId === ownerId ? { kind: 'assigned', text: `Новое на тебе: ${title}` } : { kind: 'created', text: `${event.actorName} создал: ${title}` };
  }
  if (event.action !== 'updated' || !before || !after) return null;
  if (after.status === 'done' && before.status !== 'done') return { kind: 'done', text: `${event.actorName} закрыл: ${title}` };
  if (after.assigneeId === ownerId && before.assigneeId !== ownerId) return { kind: 'assigned', text: `Новое на тебе: ${title}` };
  if (after.deadline && after.deadline !== before.deadline) {
    return { kind: 'rescheduled', text: before.deadline ? `Срок перенесён: ${title} ${formatDayMonth(before.deadline)} → ${formatDayMonth(after.deadline)}` : `Срок поставлен: ${title} → ${formatDayMonth(after.deadline)}` };
  }
  if (after.status && before.status && after.status !== before.status) return { kind: 'status', text: `${event.actorName} перевёл ${STATUS_LABEL[after.status] ?? after.status}: ${title}` };
  return null;
}
