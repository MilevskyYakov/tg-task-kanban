// Read queries for HQ. One query for tasks across the owner's boards, one for audit events.
import { taskColumns, type Database } from '../db.js';
import type { HqTaskStatus } from './contract.js';
import { dateInTz, normalizeDeadline } from './dates.js';
import type { RuleEvent, RuleEventState, RuleTask } from './types.js';

// Done tasks older than this are not loaded: they do not affect the week pace, strip or open lists.
export const DONE_WINDOW_DAYS = 90;

export async function hqTasks(db: Database, userId: string, timezone: string): Promise<RuleTask[]> {
  const result = await db.query(`SELECT ${taskColumns}, t.completed_at, b.name AS board_name FROM tasks t
    JOIN boards b ON b.id = t.board_id
    JOIN available_memberships m ON m.board_id = b.id AND m.user_id = $1
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN users assignee ON assignee.id = t.assignee_user_id
    LEFT JOIN tasks blocker ON blocker.id = t.blocked_by_task_id AND blocker.board_id = t.board_id
    WHERE t.archived_at IS NULL AND b.status = 'active'
      AND (t.status <> 'done' OR t.completed_at IS NULL OR t.completed_at > now() - ($2 * interval '1 day'))
    ORDER BY t.created_at, t.id`, [userId, DONE_WINDOW_DAYS]);
  return result.rows.map((row): RuleTask => ({
    id: row.id, boardId: row.board_id, boardName: row.board_name, title: row.title, description: row.description ?? null,
    status: row.status as HqTaskStatus,
    assigneeId: row.assignee_user_id === null || row.assignee_user_id === undefined ? null : String(row.assignee_user_id),
    assigneeName: row.assignee_name ?? null, projectName: row.project_name ?? null,
    deadline: normalizeDeadline(row.deadline_date ?? row.deadline, timezone),
    createdAt: new Date(row.created_at).toISOString(),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    issueUrl: row.issue_url ?? null, blockedByTaskId: row.blocked_by_task_id ?? null, version: String(row.version),
    importance: row.importance ?? null, urgency: row.urgency ?? null,
    recurrenceId: row.recurrence_template_id ?? null,
    occurrenceDate: row.occurrence_at ? dateInTz(row.occurrence_at, timezone) : null,
    waitReason: row.wait_reason ?? null,
    waitCheckAt: normalizeDeadline(row.wait_check_at, timezone)
  }));
}

type EventRow = {
  task_id: string; board_id: string; actor_id: string; actor_name: string; action: string; created_at: Date;
  has_before: boolean; has_after: boolean;
  before_deadline: string | null; before_status: string | null; before_assignee: string | null;
  after_deadline: string | null; after_status: string | null; after_assignee: string | null;
};

export async function hqEvents(db: Database, taskIds: readonly string[], timezone: string): Promise<RuleEvent[]> {
  if (!taskIds.length) return [];
  // Only the three tracked fields leave the database, never whole snapshots.
  const result = await db.query<EventRow>(`SELECT e.task_id, e.board_id, e.actor_user_id::text AS actor_id, u.first_name AS actor_name,
      e.action, e.created_at, e.before_data IS NOT NULL AS has_before, e.after_data IS NOT NULL AS has_after,
      COALESCE(e.before_data->>'deadline_date', e.before_data->>'deadline') AS before_deadline,
      e.before_data->>'status' AS before_status, e.before_data->>'assignee_user_id' AS before_assignee,
      COALESCE(e.after_data->>'deadline_date', e.after_data->>'deadline') AS after_deadline,
      e.after_data->>'status' AS after_status, e.after_data->>'assignee_user_id' AS after_assignee
    FROM task_audit_events e JOIN users u ON u.id = e.actor_user_id
    WHERE e.task_id = ANY($1::uuid[]) ORDER BY e.created_at, e.id`, [taskIds]);
  const state = (has: boolean, deadline: string | null, status: string | null, assigneeId: string | null): RuleEventState | null =>
    has ? { deadline: normalizeDeadline(deadline, timezone), status, assigneeId } : null;
  return result.rows.map((row) => ({
    taskId: row.task_id, boardId: row.board_id, at: new Date(row.created_at).toISOString(), actorId: row.actor_id, actorName: row.actor_name, action: row.action,
    before: state(row.has_before, row.before_deadline, row.before_status, row.before_assignee),
    after: state(row.has_after, row.after_deadline, row.after_status, row.after_assignee)
  }));
}

export async function ownerName(db: Database, userId: string): Promise<string> {
  const result = await db.query<{ first_name: string }>('SELECT first_name FROM users WHERE id = $1', [userId]);
  return result.rows[0]?.first_name ?? '';
}
