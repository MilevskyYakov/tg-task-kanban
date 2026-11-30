// HQ data contract. Keep byte-identical with apps/web/src/hq/contract.ts.
// Spec: docs/hq/spec.md

export type HqLayer = 'mine' | 'waiting' | 'unowned';
export type HqTaskState = 'planned' | 'in_progress' | 'stalled' | 'waiting' | 'done';
export type HqTaskStatus = 'todo' | 'in_progress' | 'waiting' | 'done';

export interface HqSubtaskRef {
  id: string;
  boardId: string;
  title: string;
  deadline: string | null; // YYYY-MM-DD in HQ timezone
  reschedules: number;
  done: boolean;
}

export interface HqTask {
  id: string;
  boardId: string;
  boardName: string;
  title: string;
  status: HqTaskStatus;
  layer: HqLayer;
  state: HqTaskState;
  directionId: string | null;
  directionName: string | null;
  projectName: string | null;
  assigneeName: string | null;
  deadline: string | null; // YYYY-MM-DD in HQ timezone
  overdueDays: number; // 0 when not overdue
  reschedules: number; // times the deadline moved later
  daysWithoutMovement: number; // days since last audit event of the task or its subtasks
  inProgressSince: string | null; // ISO timestamp
  issueUrl: string | null;
  parentId: string | null;
  subtasks: { done: number; total: number; remaining: HqSubtaskRef[] } | null;
  recurring: boolean; // instance of a Taska recurrence; its occurrence day acts as the deadline
  waitReason: string | null; // status waiting: what we wait for
  waitCheckAt: string | null; // status waiting: YYYY-MM-DD when to check, in HQ timezone
  version: string;
  reasons: string[]; // short Russian reasons, e.g. "срок сегодня", "перенесено 3 раза"
}

export type HqDirectionSignalKind = 'due' | 'stalled' | 'waiting' | 'quiet' | 'empty' | 'ok';

export type HqDirectionStatus = 'active' | 'paused' | 'future';

export interface HqDirection {
  id: string; // stable: vault page path, or "project:<name>" when vault is unavailable, or "none"
  name: string;
  status: HqDirectionStatus; // paused/future: no cells, no signal; shown as a quiet line
  currentPage: string | null; // vault-relative path of the role: current page
  nextStep: string | null;
  cells: { taskId: string; boardId: string; state: HqTaskState }[]; // mine + waiting tasks, open first
  signal: { kind: HqDirectionSignalKind; text: string };
  daysWithoutMovement: number | null;
}

export interface HqChange {
  at: string; // ISO timestamp
  kind: 'done' | 'assigned' | 'rescheduled' | 'status' | 'created';
  text: string; // ready-to-show Russian line
  actorName: string;
  taskId: string;
  boardId: string;
  directionName: string | null;
}

export interface HqRitual {
  kind: 'plan' | 'retro'; // weekly plan (Monday) or weekly retro (Sunday)
  title: string;
  taskId: string;
  boardId: string;
}

export interface HqWeekResult {
  title: string; // "Заказы Кайроса"
  goal: string | null; // "К воскресенью: …"
  check: string | null; // "Проверка: …"
  done: number; // linked cards closed this week
  open: number; // linked cards still open
}

export interface HqWeek {
  title: string; // first "# " heading of the week file
  page: string; // vault-relative path
  results: HqWeekResult[];
}

export interface HqOverview {
  generatedAt: string; // ISO
  today: string; // YYYY-MM-DD in HQ timezone
  timezone: string;
  greetingName: string;
  summary: string; // one sentence for the header
  monthGoal: string | null;
  primaryAction: { label: string; taskId: string; boardId: string } | null;
  ritual: HqRitual | null; // open weekly plan/retro card due today
  week: HqWeek | null; // results of the current week from the Vault week file
  pace: {
    doneThisWeek: number;
    doneLastWeek: number;
    inProgress: number; // includes stalled
    inProgressLimit: number;
    stalled: number;
    waiting: number;
    overdue: number;
    unowned: number;
    strip: { taskId: string; boardId: string; state: HqTaskState }[]; // one mark per "mine" task (open + done this week)
  };
  now: HqTask | null;
  lists: {
    today: HqTask[]; // mine, deadline <= today, not done
    inProgress: HqTask[]; // mine, status in_progress (stalled first)
    next: HqTask[]; // 3..5 candidates with reasons
    waiting: HqTask[]; // mine, status waiting: overdue checks first, then by check date
  };
  directions: HqDirection[];
  changes: HqChange[]; // last 24h, newest first, max 10
  sources: {
    taska: { boards: number; fetchedAt: string };
    vault: { ok: boolean; snapshotAt: string | null; error: string | null };
  };
}

export type HqActionName = 'start' | 'defer' | 'plan' | 'done' | 'reschedule';

export interface HqActionRequest {
  action: HqActionName;
  version: string; // HqTask.version; stale version -> 409
  date?: string; // YYYY-MM-DD, required for reschedule
}

export interface HqActionResponse {
  ok: true;
  task: { id: string; boardId: string; status: HqTaskStatus; deadline: string | null; version: string };
}

// Routes (all require Taska session cookie AND user id === HQ_OWNER_USER_ID, otherwise 404):
//   GET  /api/hq/overview                                -> HqOverview
//   POST /api/hq/boards/:boardId/tasks/:taskId/action    -> HqActionResponse | 409 { error, current } | 400 | 404
