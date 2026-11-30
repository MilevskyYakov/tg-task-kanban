// Pure HQ rules: normalized tasks + audit events + directions + now -> HqOverview. No DB, no fs.
import { buildChanges } from './changes.js';
import type { HqOverview, HqTask, HqTaskState } from './contract.js';
import { addDays, dateInTz, formatDayMonth, plural, weekStart } from './dates.js';
import { buildDirections, directionIdle } from './directions.js';
import { deriveTasks } from './derive.js';
import { candidates, inProgressList, MAX_NEXT, pickNow, todayList } from './picks.js';
import { normalizeRecurring, pickRitual, waitingList } from './routine.js';
import { weekProgress } from './week.js';
import type { DTask, RuleInput } from './types.js';

const LABEL_LIMIT = 40;
const SUMMARY_HORIZON_DAYS = 7;
const STRIP_RANK: Record<HqTaskState, number> = { done: 0, in_progress: 1, stalled: 2, planned: 3, waiting: 4 };

const toView = ({ importance, urgency, createdAt, completedAt, blocked, lastEventMs, ...view }: DTask): HqTask => {
  void importance; void urgency; void createdAt; void completedAt; void blocked; void lastEventMs;
  return view;
};
const withReasons = (task: DTask, first: string | null): DTask =>
  first ? { ...task, reasons: [first, ...task.reasons.filter((reason) => reason !== first)] } : task;
const shorten = (title: string) => (title.length > LABEL_LIMIT ? `${title.slice(0, LABEL_LIMIT - 1).trimEnd()}…` : title);

export function summarize(input: { today: DTask[]; mine: DTask[]; todayDate: string; stallDays: number }): string {
  const { today, mine, todayDate, stallDays } = input;
  const parts: string[] = [];
  const overdue = today.filter((task) => task.overdueDays > 0).length;
  if (today.length) parts.push(`Сегодня ${today.length} ${plural(today.length, ['дело', 'дела', 'дел'])}${overdue ? `, из них ${overdue} просрочено` : ''}.`);
  const horizon = addDays(todayDate, SUMMARY_HORIZON_DAYS);
  const upcoming = mine.filter((task) => task.state !== 'done' && task.deadline !== null && task.deadline > todayDate && task.deadline <= horizon)
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!) || a.createdAt.localeCompare(b.createdAt))[0];
  if (upcoming) {
    const when = upcoming.deadline === addDays(todayDate, 1) ? 'срок завтра' : `срок ${formatDayMonth(upcoming.deadline!)}`;
    parts.push(`${upcoming.directionName && upcoming.directionId !== 'none' ? upcoming.directionName : shorten(upcoming.title)}: ${when}.`);
  }
  const hanging = mine.filter((task) => task.status === 'in_progress' && task.daysWithoutMovement > stallDays).length;
  if (hanging) parts.push(`${hanging} ${plural(hanging, ['задача висит', 'задачи висят', 'задач висят'])} в работе больше ${stallDays} ${plural(stallDays, ['дня', 'дней', 'дней'])}.`);
  return parts.join(' ') || 'На сегодня срочного нет.';
}

export function buildOverview(input: RuleInput): HqOverview {
  const { now, config } = input;
  const todayDate = dateInTz(now, config.timezone) ?? now.toISOString().slice(0, 10);
  const thisWeek = weekStart(todayDate);
  const lastWeek = addDays(thisWeek, -7);
  const completedDate = (task: DTask) => (task.completedAt ? dateInTz(task.completedAt, config.timezone) : null);
  const all = deriveTasks({ ...input, tasks: normalizeRecurring(input.tasks) }, todayDate);
  const mine = all.filter((task) => task.layer === 'mine');
  const doneIn = (from: string, to: string | null) => mine.filter((task) => {
    const date = task.state === 'done' ? completedDate(task) : null;
    return date !== null && date >= from && (to === null || date < to);
  });
  const doneThisWeek = doneIn(thisWeek, null);

  // Unowned cards are only a counter: they never drive idle days, signals, phantom directions or changes.
  const tracked = all.filter((task) => task.layer !== 'unowned');
  const idle = directionIdle(tracked, now);
  // Paused/future directions never trigger the "направление стоит" candidate.
  for (const direction of input.directions) if (direction.status === 'paused' || direction.status === 'future') idle.delete(direction.id);
  const ranked = candidates(mine, todayDate, idle);
  const nowPick = pickNow(mine, todayDate, ranked);
  const today = todayList(mine, todayDate);
  const listed = new Set([nowPick?.task.id, ...today.map((task) => task.id)]);
  const next = ranked.filter((item) => !listed.has(item.task.id)).slice(0, MAX_NEXT).map((item) => withReasons(item.task, item.reason));
  const inProgress = inProgressList(mine);
  const nowTask = nowPick ? withReasons(nowPick.task, nowPick.reason) : null;
  const ritual = pickRitual(mine, todayDate);
  const primaryAction = ritual ? { label: `Начать: ${ritual.title.toLowerCase()}`, taskId: ritual.taskId, boardId: ritual.boardId }
    : nowTask ? { label: `Открыть: ${shorten(nowTask.title)}`, taskId: nowTask.id, boardId: nowTask.boardId } : null;

  const open = all.filter((task) => task.state !== 'done');
  const strip = [...doneThisWeek, ...mine.filter((task) => task.state !== 'done')]
    .sort((a, b) => STRIP_RANK[a.state] - STRIP_RANK[b.state])
    .map((task) => ({ taskId: task.id, boardId: task.boardId, state: task.state }));

  return {
    generatedAt: now.toISOString(),
    today: todayDate,
    timezone: config.timezone,
    greetingName: config.ownerName,
    summary: summarize({ today, mine, todayDate, stallDays: config.stallDays }),
    monthGoal: input.monthGoal,
    primaryAction,
    ritual,
    week: weekProgress(input.week, mine, thisWeek, completedDate),
    pace: {
      doneThisWeek: doneThisWeek.length,
      doneLastWeek: doneIn(lastWeek, thisWeek).length,
      inProgress: inProgress.length,
      inProgressLimit: config.inProgressLimit,
      stalled: inProgress.filter((task) => task.state === 'stalled').length,
      waiting: open.filter((task) => task.state === 'waiting').length,
      overdue: mine.filter((task) => task.overdueDays > 0).length,
      unowned: open.filter((task) => task.layer === 'unowned').length,
      strip
    },
    now: nowTask ? toView(nowTask) : null,
    lists: { today: today.map(toView), inProgress: inProgress.map(toView), next: next.map(toView), waiting: waitingList(mine).map(toView) },
    directions: buildDirections(input.directions, tracked, todayDate, now, thisWeek, completedDate),
    changes: buildChanges(input.events, tracked, config.ownerId, now),
    sources: { taska: { boards: input.boards, fetchedAt: now.toISOString() }, vault: input.vault }
  };
}
