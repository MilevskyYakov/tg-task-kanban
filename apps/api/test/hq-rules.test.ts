import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, dateInTz, normalizeDeadline, plural, weekStart } from '../src/hq/dates.js';
import { parentIdFrom } from '../src/hq/derive.js';
import { mergeDirections } from '../src/hq/project-directions.js';
import { buildOverview, summarize } from '../src/hq/rules.js';
import type { RuleConfig, RuleDirection, RuleEvent, RuleInput, RuleTask } from '../src/hq/types.js';

const OWNER = '100';
const OTHER = '200';
const TZ = 'Asia/Ho_Chi_Minh';
const NOW = new Date('2026-11-30T05:00:00Z'); // Monday 12:00 in Ho Chi Minh
const config: RuleConfig = { ownerId: OWNER, ownerName: 'Яков', timezone: TZ, inProgressLimit: 4, stallDays: 5 };
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const daysAgo = (days: number, hours = 0) => new Date(NOW.getTime() - days * 86_400_000 - hours * 3_600_000).toISOString();

let counter = 0;
const task = (patch: Partial<RuleTask> = {}): RuleTask => {
  counter += 1;
  return { id: uid(counter), boardId: uid(900), boardName: 'Доска', title: `Задача ${counter}`, description: null, status: 'todo', assigneeId: OWNER, assigneeName: 'Яков',
    projectName: null, deadline: null, createdAt: daysAgo(30), completedAt: null, issueUrl: null, blockedByTaskId: null, version: '1', importance: null, urgency: null, ...patch };
};
const event = (taskId: string, patch: Partial<RuleEvent> = {}): RuleEvent => ({ taskId, boardId: uid(900), at: daysAgo(1), actorId: OWNER, actorName: 'Яков', action: 'updated', before: null, after: null, ...patch });
const resched = (taskId: string, from: string, to: string, at = daysAgo(2)) =>
  event(taskId, { at, before: { deadline: from, status: 'todo', assigneeId: OWNER }, after: { deadline: to, status: 'todo', assigneeId: OWNER } });
const direction = (name: string, projects: string[]): RuleDirection => ({ id: `page/${name}.md`, name, currentPage: `page/${name}.md`, nextStep: null, projects });
const overview = (tasks: RuleTask[], events: RuleEvent[] = [], directions: RuleDirection[] = [], now = NOW) =>
  buildOverview({ tasks, events, directions, now, config, monthGoal: null, boards: 1, vault: { ok: true, snapshotAt: null, error: null } } satisfies RuleInput);

test('dates: today and deadlines are computed in the HQ timezone, weeks start on Monday', () => {
  assert.equal(dateInTz(new Date('2026-11-29T20:00:00Z'), TZ), '2026-11-30');
  assert.equal(dateInTz(new Date('2026-11-29T20:00:00Z'), 'UTC'), '2026-11-29');
  assert.equal(normalizeDeadline('2026-12-01T20:00:00Z', TZ), '2026-12-02');
  assert.equal(normalizeDeadline('2026-12-01', TZ), '2026-12-01');
  assert.equal(weekStart('2026-11-30'), '2026-11-30');
  assert.equal(weekStart('2026-11-29'), '2026-11-23');
  assert.equal(weekStart('2026-12-02'), '2026-11-30');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.deepEqual([1, 2, 5, 11, 21, 22].map((n) => plural(n, ['дело', 'дела', 'дел'])), ['дело', 'дела', 'дел', 'дел', 'дело', 'дела']);
});

test('today list and overdue days', () => {
  const overdue = task({ deadline: '2026-11-28' });
  const due = task({ deadline: '2026-11-30' });
  const future = task({ deadline: '2026-12-05' });
  const done = task({ deadline: '2026-11-20', status: 'done', completedAt: daysAgo(1) });
  const result = overview([future, due, overdue, done]);
  assert.equal(result.today, '2026-11-30');
  assert.deepEqual(result.lists.today.map((item) => item.id), [overdue.id, due.id]);
  assert.equal(result.lists.today[0].overdueDays, 2);
  assert.deepEqual(result.lists.today[0].reasons, ['просрочено 2 дн.']);
  assert.deepEqual(result.lists.today[1].reasons, ['срок сегодня']);
  assert.equal(result.pace.overdue, 1);
  assert.equal(result.lists.today.every((item) => item.layer === 'mine'), true);
});

test('reschedules count only moves from a set date to a later date', () => {
  const t = task({ deadline: '2026-12-04', status: 'in_progress' });
  const events = [
    resched(t.id, '2026-11-28', '2026-11-30', daysAgo(4)),
    resched(t.id, '2026-11-30', '2026-12-02', daysAgo(3)),
    resched(t.id, '2026-12-02', '2026-12-01', daysAgo(2)), // earlier: not a reschedule
    event(t.id, { at: daysAgo(2), before: { deadline: null, status: 'todo', assigneeId: OWNER }, after: { deadline: '2026-12-03', status: 'todo', assigneeId: OWNER } }), // first deadline
    resched(t.id, '2026-12-01', '2026-12-04', daysAgo(1))
  ];
  const result = overview([t], events);
  assert.equal(result.lists.inProgress[0].reschedules, 3);
  assert.ok(result.lists.inProgress[0].reasons.includes('перенесено 3 раза'));
});

test('stalled: more than stallDays without movement, or two reschedules', () => {
  const fresh = task({ status: 'in_progress' });
  const edge = task({ status: 'in_progress' });
  const old = task({ status: 'in_progress' });
  const moved = task({ status: 'in_progress', deadline: '2026-12-10' });
  const events = [event(fresh.id, { at: daysAgo(1) }), event(edge.id, { at: daysAgo(5, 1) }), event(old.id, { at: daysAgo(6, 1) }),
    event(moved.id, { at: daysAgo(1) }), resched(moved.id, '2026-12-01', '2026-12-05', daysAgo(1)), resched(moved.id, '2026-12-05', '2026-12-10', daysAgo(1))];
  const result = overview([fresh, edge, old, moved], events);
  const state = (id: string) => result.lists.inProgress.find((item) => item.id === id)?.state;
  assert.equal(state(fresh.id), 'in_progress');
  assert.equal(state(edge.id), 'in_progress');
  assert.equal(state(old.id), 'stalled');
  assert.equal(state(moved.id), 'stalled');
  assert.equal(result.pace.stalled, 2);
  assert.equal(result.pace.inProgress, 4);
  assert.deepEqual(result.lists.inProgress.slice(0, 2).map((item) => item.state), ['stalled', 'stalled']);
  assert.match(summarize({ today: [], mine: [], todayDate: '2026-11-30', stallDays: 5 }), /срочного нет/);
  assert.match(result.summary, /1 задача висит в работе больше 5 дней\./);
});

test('subtask movement counts for the parent and parents link through uuid or url', () => {
  const parent = task({ status: 'in_progress', title: 'Родитель' });
  const kid = task({ description: `Родитель: ${parent.id}`, deadline: '2026-12-01' });
  const linkKid = task({ description: `см. https://example.com/t/${parent.id.toUpperCase()}/x`, status: 'done', completedAt: daysAgo(1) });
  const stranger = task({ description: `Родитель: ${uid(7777)}` });
  const events = [event(parent.id, { at: daysAgo(9) }), event(kid.id, { at: daysAgo(1) })];
  const result = overview([parent, kid, linkKid, stranger], events);
  const view = result.lists.inProgress[0];
  assert.equal(view.daysWithoutMovement, 1, 'recent subtask event keeps the parent moving');
  assert.equal(view.state, 'in_progress');
  assert.deepEqual(view.subtasks && { done: view.subtasks.done, total: view.subtasks.total, remaining: view.subtasks.remaining.map((item) => item.id) }, { done: 1, total: 2, remaining: [kid.id] });
  assert.equal(parentIdFrom(`Родитель: ${parent.id}`, new Set([parent.id]), kid.id), parent.id);
  assert.equal(parentIdFrom(`Родитель: ${kid.id}`, new Set([kid.id]), kid.id), null);
  assert.equal(parentIdFrom(null, new Set([parent.id]), kid.id), null);
});

test('parent cycles are ignored', () => {
  const a = task(); const b = task();
  const linked = [{ ...a, description: `Родитель: ${b.id}` }, { ...b, description: `Родитель: ${a.id}` }];
  const result = overview(linked);
  assert.equal(result.directions.length > 0, true);
  assert.equal(result.pace.strip.length, 2);
});

test('next candidates: ordering, reasons, limit and no duplicate with now', () => {
  const nowTask = task({ status: 'in_progress', deadline: '2026-11-29', title: 'Горит' });
  const overdue = task({ deadline: '2026-11-27', title: 'Просрочена' });
  const tomorrow = task({ deadline: '2026-12-01' });
  const soon = task({ deadline: '2026-12-02' });
  const far = task({ deadline: '2026-12-20' });
  const both = task({ importance: true, urgency: true });
  const parent = task({ status: 'in_progress', title: 'Большая' });
  const step1 = task({ description: `Родитель: ${parent.id}`, deadline: '2026-12-15' });
  const step2 = task({ description: `Родитель: ${parent.id}`, deadline: '2026-12-16' });
  const blocker = task({ status: 'in_progress' });
  const blocked = task({ deadline: '2026-11-30', blockedByTaskId: blocker.id });
  const waiting = task({ status: 'waiting', deadline: '2026-11-30' });
  const result = overview([far, soon, tomorrow, both, step2, step1, overdue, parent, nowTask, blocker, blocked, waiting]);
  assert.equal(result.now?.id, nowTask.id, 'overdue in_progress wins');
  assert.equal(result.primaryAction?.label, 'Открыть: Горит');
  assert.deepEqual(result.lists.next.slice(0, 4).map((item) => item.id), [tomorrow.id, soon.id, both.id, step1.id]);
  assert.deepEqual(result.lists.next.slice(0, 4).map((item) => item.reasons[0]), ['срок завтра', 'срок 02.12', 'важно и срочно', 'следующий шаг: Большая']);
  assert.ok(result.lists.today.some((item) => item.id === overdue.id));
  assert.ok(!result.lists.next.some((item) => [overdue.id, blocked.id, waiting.id].includes(item.id)));
  assert.ok(result.lists.next.length <= 5);
});

test('now: any due task, then nearest in-progress, then first candidate', () => {
  const dueTodo = task({ deadline: '2026-11-30' });
  assert.equal(overview([dueTodo, task({ status: 'in_progress', deadline: '2026-12-09' })]).now?.id, dueTodo.id);
  const near = task({ status: 'in_progress', deadline: '2026-12-02' });
  assert.equal(overview([task({ status: 'in_progress', deadline: '2026-12-09' }), near]).now?.id, near.id);
  const tomorrow = task({ deadline: '2026-12-01' });
  const picked = overview([task({ deadline: '2026-12-30' }), tomorrow]);
  assert.equal(picked.now?.id, tomorrow.id);
  assert.deepEqual(picked.now?.reasons.slice(0, 1), ['срок завтра']);
  const empty = overview([]);
  assert.equal(empty.now, null);
  assert.equal(empty.primaryAction, null);
  assert.equal(empty.summary, 'На сегодня срочного нет.');
});

test('summary omits zero parts and keeps the template otherwise', () => {
  const dueA = task({ deadline: '2026-11-30', projectName: 'Мементо' });
  const dueB = task({ deadline: '2026-11-29' });
  const later = task({ deadline: '2026-12-01', projectName: 'Мементо' });
  const hanging = task({ status: 'in_progress' });
  const dirs = [direction('Мементо', ['Мементо'])];
  const full = overview([dueA, dueB, later, hanging], [event(hanging.id, { at: daysAgo(8) })], dirs);
  assert.equal(full.summary, 'Сегодня 2 дела, из них 1 просрочено. Мементо: срок завтра. 1 задача висит в работе больше 5 дней.');
  assert.equal(overview([dueA, dueB], [], dirs).summary, 'Сегодня 2 дела, из них 1 просрочено.');
  assert.equal(overview([later], [], dirs).summary, 'Мементо: срок завтра.');
  assert.equal(overview([task({ deadline: '2026-12-07', title: 'Письмо' })]).summary, 'Письмо: срок 07.12.');
  assert.equal(overview([task({ deadline: '2026-12-08' })]).summary, 'На сегодня срочного нет.', 'beyond 7 days is omitted');
  assert.equal(overview([dueA, task({ deadline: '2026-12-19' })], [], dirs).summary, 'Сегодня 1 дело.');
});

test('pace: weeks start on Monday in the HQ timezone', () => {
  // NOW is Monday 12:00 ICT; Sunday 23:00 ICT is last week, Monday 00:10 ICT is this week.
  const sunday = task({ status: 'done', completedAt: '2026-11-29T16:00:00Z' });
  const monday = task({ status: 'done', completedAt: '2026-11-29T17:10:00Z' });
  const prevMonday = task({ status: 'done', completedAt: '2026-11-22T17:00:00Z' }); // Mon 00:00 ICT of previous week
  const tooOld = task({ status: 'done', completedAt: '2026-11-22T16:59:00Z' });
  const others = task({ status: 'done', completedAt: daysAgo(0), assigneeId: OTHER });
  const result = overview([sunday, monday, prevMonday, tooOld, others], [], [direction('X', ['X'])]);
  assert.equal(result.pace.doneThisWeek, 1);
  assert.equal(result.pace.doneLastWeek, 2);
  assert.equal(result.pace.strip.length, 1);
  assert.equal(result.pace.strip[0].state, 'done');
});

test('layers, counters and strip', () => {
  const dirs = [direction('Мементо', ['мементо'])];
  const mineOpen = task({ projectName: 'Мементо' });
  const waitingMine = task({ status: 'waiting' });
  const other = task({ assigneeId: OTHER, assigneeName: 'Влад', projectName: 'Мементо' });
  const otherNoDir = task({ assigneeId: OTHER, assigneeName: 'Влад', projectName: 'Чужой' });
  const unowned = task({ assigneeId: null, assigneeName: null });
  const result = overview([mineOpen, waitingMine, other, otherNoDir, unowned], [], dirs);
  assert.equal(result.pace.unowned, 1);
  assert.equal(result.pace.waiting, 2);
  assert.equal(result.pace.strip.length, 2);
  const cells = result.directions.flatMap((item) => item.cells.map((cell) => cell.taskId));
  assert.ok(cells.includes(other.id));
  assert.ok(!cells.includes(otherNoDir.id));
  assert.ok(!cells.includes(unowned.id));
});

test('directions map by project name across boards and signals follow priority', () => {
  const dirs = [direction('Мементо', ['Мементо', 'Бобы']), direction('Пусто', ['Ничего']), direction('Тишина', ['Тихий']), direction('Ждём', ['Ждать'])];
  const boardB = uid(901);
  const a = task({ projectName: 'мементо', deadline: '2026-11-30' });
  const b = task({ projectName: ' Бобы ', boardId: boardB, boardName: 'Другая', status: 'in_progress' });
  const quiet = task({ projectName: 'Тихий' });
  const waiting = task({ projectName: 'Ждать', assigneeId: OTHER, assigneeName: 'Влад' });
  const loose = task({ projectName: null });
  const events = [event(quiet.id, { at: daysAgo(10) }), event(waiting.id, { at: daysAgo(3) }), event(b.id, { at: daysAgo(1) })];
  const result = overview([a, b, quiet, waiting, loose], events, dirs);
  const by = (name: string) => result.directions.find((item) => item.name === name)!;
  assert.deepEqual(by('Мементо').cells.map((cell) => cell.taskId).sort(), [a.id, b.id].sort());
  assert.equal(by('Мементо').signal.kind, 'due');
  assert.equal(by('Тишина').signal.kind, 'quiet');
  assert.equal(by('Тишина').signal.text, 'тишина 10 дн.');
  assert.equal(by('Ждём').signal.kind, 'waiting');
  assert.equal(by('Ждём').signal.text, 'ждём 3 дн.');
  assert.equal(by('Пусто').signal.kind, 'empty');
  assert.equal(by('Пусто').daysWithoutMovement, null);
  assert.equal(by('Без направления').cells.length, 1);
  assert.equal(result.directions.at(-1)?.id, 'none');
  assert.equal(by('Мементо').daysWithoutMovement, 1);
});

test('stalled direction signal and idle direction proposes a candidate', () => {
  const dirs = [direction('Мементо', ['Мементо'])];
  const stalled = task({ projectName: 'Мементо', status: 'in_progress' });
  const idle = task({ projectName: 'Мементо' });
  const result = overview([stalled, idle], [event(stalled.id, { at: daysAgo(8) }), event(idle.id, { at: daysAgo(8) })], dirs);
  assert.equal(result.directions[0].signal.kind, 'stalled');
  assert.equal(result.lists.next[0]?.id, idle.id);
  assert.equal(result.lists.next[0]?.reasons[0], 'направление стоит 8 дн.');
});

test('changes in the last 24h exclude the owner and describe the event', () => {
  const dirs = [direction('Мементо', ['Мементо'])];
  const closed = task({ projectName: 'Мементо', assigneeId: OTHER, assigneeName: 'Владислав', status: 'done', completedAt: daysAgo(0, 2), title: 'Отчёт' });
  const assigned = task({ projectName: 'Мементо', title: 'Новая' });
  const moved = task({ projectName: 'Мементо', title: 'Срок', deadline: '2026-11-30' });
  const own = task({ projectName: 'Мементо' });
  const old = task({ projectName: 'Мементо', assigneeId: OTHER, status: 'done', completedAt: daysAgo(3) });
  const snap = (patch = {}) => ({ deadline: null, status: 'todo', assigneeId: OWNER, ...patch });
  const events = [
    event(closed.id, { at: daysAgo(0, 2), actorId: OTHER, actorName: 'Владислав', before: snap({ assigneeId: OTHER }), after: snap({ assigneeId: OTHER, status: 'done' }) }),
    event(assigned.id, { at: daysAgo(0, 3), actorId: OTHER, actorName: 'Владислав', before: snap({ assigneeId: null }), after: snap() }),
    event(moved.id, { at: daysAgo(0, 1), actorId: OTHER, actorName: 'Владислав', before: snap({ deadline: '2026-11-28' }), after: snap({ deadline: '2026-11-30' }) }),
    event(own.id, { at: daysAgo(0, 1), before: snap(), after: snap({ status: 'done' }) }),
    event(old.id, { at: daysAgo(2), actorId: OTHER, before: snap({ assigneeId: OTHER }), after: snap({ assigneeId: OTHER, status: 'done' }) })
  ];
  const result = overview([closed, assigned, moved, own, old], events, dirs);
  assert.deepEqual(result.changes.map((change) => change.text), ['Срок перенесён: Срок 28.11 → 30.11', 'Владислав закрыл: Отчёт', 'Новое на тебе: Новая']);
  assert.deepEqual(result.changes.map((change) => change.kind), ['rescheduled', 'done', 'assigned']);
  assert.equal(result.changes[0].directionName, 'Мементо');
});

test('sources and month goal are passed through', () => {
  const result = buildOverview({ tasks: [], events: [], directions: [], now: NOW, config, monthGoal: 'Цель', boards: 3, vault: { ok: false, snapshotAt: null, error: 'x' } });
  assert.equal(result.monthGoal, 'Цель');
  assert.deepEqual(result.sources.vault, { ok: false, snapshotAt: null, error: 'x' });
  assert.equal(result.sources.taska.boards, 3);
  assert.equal(result.greetingName, 'Яков');
  assert.equal(result.timezone, TZ);
});

test('projects not claimed by a vault page become directions, even without tasks; none only for projectless tasks', () => {
  const vault = [direction('Мементо', ['Мементо'])];
  const merged = mergeDirections(vault, ['мементо', 'Найм', ' найм ', 'Пустой', '[SMOKE] x', '']);
  assert.deepEqual(merged.map((item) => item.id), ['page/Мементо.md', 'project:Найм', 'project:Пустой']);
  const hiring = task({ projectName: 'Найм' });
  const loose = task({ projectName: null });
  const result = overview([hiring, loose], [], merged);
  const by = (id: string) => result.directions.find((item) => item.id === id)!;
  assert.equal(by('project:Найм').cells.length, 1);
  assert.equal(by('project:Пустой').signal.kind, 'empty');
  assert.equal(by('none').cells.length, 1);
});

test('unowned cards are only a counter: no phantom direction, no signals, no changes', () => {
  const loose = task({ assigneeId: null, assigneeName: null, status: 'waiting' });
  const inDirection = task({ assigneeId: null, assigneeName: null, projectName: 'Мементо', status: 'in_progress' });
  const result = overview([loose, inDirection], [event(loose.id, { actorId: '77', actorName: 'Владислав', action: 'created', at: daysAgo(0, 1) })],
    [direction('Мементо', ['Мементо'])]);
  assert.equal(result.pace.unowned, 2);
  assert.equal(result.directions.some((item) => item.name === 'Без направления'), false);
  const memento = result.directions.find((item) => item.name === 'Мементо')!;
  assert.equal(memento.cells.length, 0);
  assert.equal(memento.signal.kind, 'empty');
  assert.equal(result.changes.length, 0);
});

test('direction statuses: paused/future lists, hidden and page statuses merge into directions', () => {
  const page: RuleDirection = { ...direction('kAIros', ['Кайрос', 'Мнема']), pausedProjects: ['Мнема'], futureProjects: ['Доги', 'доги', 'Приложение для собак'] };
  const hidden: RuleDirection = { ...direction('Скрыт', ['Тайное']), status: 'hidden' };
  const paused: RuleDirection = { ...direction('Пауза', ['П']), status: 'paused' };
  const merged = mergeDirections([page, hidden, paused], ['Тайное', 'мнема', 'Доги', 'Обычный']);
  assert.deepEqual(merged.map((item) => [item.name, item.status ?? 'active']), [
    ['kAIros', 'active'], ['Пауза', 'paused'], ['Обычный', 'active'], ['Мнема', 'paused'], ['Доги', 'future'], ['Приложение для собак', 'future']
  ]);
  assert.deepEqual(merged[0].projects, ['Кайрос']);
  assert.equal(merged.some((item) => item.name === 'Тайное' || item.id === 'project:Тайное'), false);
});

test('hidden direction: no matrix row, tasks fall to none but stay in personal lists', () => {
  const hiddenDir: RuleDirection = { ...direction('Скрыт', ['Тайное']), status: 'hidden' };
  const secret = task({ projectName: 'Тайное', deadline: '2026-11-30' });
  const result = overview([secret], [], mergeDirections([hiddenDir], ['Тайное']));
  assert.equal(result.directions.some((item) => item.name === 'Скрыт' || item.id === 'project:Тайное'), false);
  assert.equal(result.directions.find((item) => item.id === 'none')?.cells.length, 1);
  assert.equal(result.lists.today.length, 1);
});

test('paused/future directions: no signal, no cells, no idle candidate, ordered after active, tasks stay in lists', () => {
  const page: RuleDirection = { ...direction('Живое', ['Живое']), pausedProjects: ['Мнема'], futureProjects: ['Доги'] };
  const quiet = task({ projectName: 'Живое', createdAt: daysAgo(30) });
  const pausedTask = task({ projectName: 'Мнема', createdAt: daysAgo(30), deadline: '2026-11-29' });
  const futureTask = task({ projectName: 'Доги', createdAt: daysAgo(30) });
  const result = overview([quiet, pausedTask, futureTask], [], mergeDirections([page], ['Мнема', 'Доги']));
  assert.deepEqual(result.directions.map((item) => [item.name, item.status]), [['Живое', 'active'], ['Мнема', 'paused'], ['Доги', 'future']]);
  for (const item of result.directions.slice(1)) {
    assert.equal(item.cells.length, 0);
    assert.equal(item.signal.kind, 'ok');
    assert.equal(item.daysWithoutMovement, null);
  }
  assert.equal(result.directions[0].cells.length, 1);
  assert.equal(result.lists.today.some((item) => item.id === pausedTask.id), true);
  const reasons = [...result.lists.next, ...(result.now ? [result.now] : [])].flatMap((item) => item.reasons);
  assert.equal(reasons.some((reason) => reason.startsWith('направление стоит') && result.lists.next.some((n) => n.id === futureTask.id)), false);
  assert.equal(result.lists.next.some((item) => item.id === futureTask.id), false);
  assert.equal(result.lists.next.some((item) => item.id === quiet.id && item.reasons.includes('направление стоит 30 дн.')), true);
});

test('recurring: occurrence day is the deadline, only the newest open instance of a series stays', () => {
  const series = uid(700);
  const old = task({ title: 'Найм: отправить 5 откликов', recurrenceId: series, occurrenceDate: '2026-11-28' });
  const fresh = task({ title: 'Найм: отправить 5 откликов', recurrenceId: series, occurrenceDate: '2026-11-30' });
  const closed = task({ title: 'Найм: отправить 5 откликов', recurrenceId: series, occurrenceDate: '2026-11-27', status: 'done', completedAt: daysAgo(3) });
  const result = overview([old, fresh, closed]);
  assert.deepEqual(result.lists.today.map((item) => item.id), [fresh.id]);
  assert.equal(result.lists.today[0].deadline, '2026-11-30');
  assert.equal(result.lists.today[0].recurring, true);
  assert.deepEqual(result.lists.today[0].reasons, ['срок сегодня']);
  assert.equal(result.pace.overdue, 0);
});

test('ritual: open «Ретро недели» due today leads the header and the primary action', () => {
  const retro = task({ title: 'Ретро недели', recurrenceId: uid(701), occurrenceDate: '2026-11-30' });
  const plan = task({ title: 'План недели', recurrenceId: uid(702), occurrenceDate: '2026-11-30' });
  const other = task({ deadline: '2026-11-30', status: 'in_progress' });
  const result = overview([other, plan, retro]);
  assert.deepEqual(result.ritual, { kind: 'retro', title: 'Ретро недели', taskId: retro.id, boardId: retro.boardId });
  assert.equal(result.primaryAction?.taskId, retro.id);
  assert.equal(result.primaryAction?.label, 'Начать: ретро недели');
  const doneRetro = overview([{ ...retro, status: 'done', completedAt: daysAgo(0) }, other]);
  assert.equal(doneRetro.ritual, null);
  assert.equal(doneRetro.primaryAction?.taskId, other.id);
});

test('waiting: own waiting cards are listed by check date; a due check goes to today with a reason', () => {
  const later = task({ status: 'waiting', waitReason: 'Ждём ответ клиента', waitCheckAt: '2026-12-03' });
  const due = task({ status: 'waiting', waitReason: 'Ждём оплату', waitCheckAt: '2026-11-29' });
  const noDate = task({ status: 'waiting', waitReason: 'Без даты' });
  const others = task({ status: 'waiting', assigneeId: OTHER, projectName: 'Проект' });
  const result = overview([later, noDate, due, others], [], [direction('Проект', ['Проект'])]);
  assert.deepEqual(result.lists.waiting.map((item) => item.id), [due.id, later.id, noDate.id]);
  assert.equal(result.lists.waiting[0].waitReason, 'Ждём оплату');
  assert.equal(result.lists.waiting[0].waitCheckAt, '2026-11-29');
  assert.deepEqual(result.lists.today.map((item) => item.id), [due.id]);
  assert.ok(result.lists.today[0].reasons.includes('пора проверить ответ'));
});

test('week: results come from the week plan and count linked cards', () => {
  const offers = task({ title: 'Заказы: отправить 10 откликов на проекты и тендеры', recurrenceId: uid(703), occurrenceDate: '2026-11-30' });
  const offersDone = task({ title: 'Заказы: отправить 10 откликов на проекты и тендеры', recurrenceId: uid(703), occurrenceDate: '2026-11-29', status: 'done', completedAt: daysAgo(0, 1) });
  const lead = task({ title: 'Заказ · Деталион: ИИ-сотрудник', status: 'in_progress' });
  const oldDone = task({ title: 'Заказ · Старый', status: 'done', completedAt: daysAgo(9) });
  const week = { title: 'Неделя 49', page: 'Дневник/2026/Ноябрь/Неделя 49/2026-W49.md', results: [
    { title: 'Заказы Кайроса', goal: 'следующий шаг по каждому лиду', check: 'таблица', cards: ['Заказы: отправить 10 откликов…', 'Заказ · …'] },
    { title: 'YouTube', goal: null, check: null, cards: [] }
  ] };
  const result = buildOverview({ tasks: [offers, offersDone, lead, oldDone], events: [], directions: [], now: NOW, config, monthGoal: null, week, boards: 1, vault: { ok: true, snapshotAt: null, error: null } });
  assert.deepEqual(result.week, { title: 'Неделя 49', page: week.page, results: [
    { title: 'Заказы Кайроса', goal: 'следующий шаг по каждому лиду', check: 'таблица', done: 1, open: 2 },
    { title: 'YouTube', goal: null, check: null, done: 0, open: 0 }
  ] });
  assert.equal(overview([offers]).week, null);
});
