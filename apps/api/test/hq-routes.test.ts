import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { addChecklistItem, createDatabase, createProject, createTask, login, taskCollaboration } from '../src/db.js';
import type { HqOverview } from '../src/hq/contract.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is required');

test('HQ routes: owner-only access, overview, actions with audit, version conflicts', async () => {
  const db = createDatabase(url);
  const stamp = randomBytes(6).readUIntBE(0, 6);
  const base: Config = { botToken: 'test', databaseUrl: url, sessionSecret: 'isolated-test-secret-only', initDataMaxAgeSeconds: 60, sessionMaxAgeSeconds: 60,
    host: '127.0.0.1', port: 2240, production: false, webhookSecret: 'isolated-webhook-only', publicUrl: 'https://example.test', botUsername: 'test_bot' };
  const owner = await login(db, { id: stamp, first_name: 'HQ owner' }, 3600, base.sessionSecret);
  const other = await login(db, { id: stamp + 1, first_name: 'HQ member' }, 3600, base.sessionSecret);
  const boardId = randomUUID();
  const config: Config = { ...base, hq: { ownerUserId: owner.userId, timezone: 'Asia/Ho_Chi_Minh', inProgressLimit: 4, stallDays: 5 } };
  const app = buildApp(config, db);
  const disabled = buildApp(base, db);
  const ownerCookies = { session: owner.token };
  try {
    await db.query("INSERT INTO boards (id, type, name, telegram_chat_id, status) VALUES ($1, 'chat', 'HQ tests', $2, 'active')", [boardId, -stamp]);
    for (const id of [owner.userId, other.userId]) await db.query("INSERT INTO memberships (board_id, user_id, role) VALUES ($1, $2, 'member')", [boardId, id]);
    const project = await createProject(db, owner.userId, boardId, 'HQ-Проект');
    const mine = await createTask(db, owner.userId, boardId, { title: 'Моя', assigneeUserId: owner.userId, projectId: project.id, deadlineDate: '2026-01-10', deadlineTimezone: 'Asia/Ho_Chi_Minh' });
    const theirs = await createTask(db, owner.userId, boardId, { title: 'Чужая', assigneeUserId: other.userId, projectId: project.id });
    const withChecklist = await createTask(db, owner.userId, boardId, { title: 'С чек-листом', assigneeUserId: owner.userId });
    await addChecklistItem(db, owner.userId, boardId, withChecklist.id, 'шаг');
    const action = (taskId: string, payload: unknown, cookies: Record<string, string> = ownerCookies, target = boardId) =>
      app.inject({ method: 'POST', url: `/api/hq/boards/${target}/tasks/${taskId}/action`, cookies, payload: payload as object });

    // access: only the configured owner sees HQ; everyone else gets a plain 404
    assert.equal((await app.inject({ method: 'GET', url: '/api/hq/overview' })).statusCode, 404);
    const foreign = await app.inject({ method: 'GET', url: '/api/hq/overview', cookies: { session: other.token } });
    assert.equal(foreign.statusCode, 404);
    assert.deepEqual(foreign.json(), { error: 'not found' });
    assert.equal((await disabled.inject({ method: 'GET', url: '/api/hq/overview', cookies: ownerCookies })).statusCode, 404);
    assert.equal((await action(mine.id, { action: 'start', version: mine.version }, { session: other.token })).statusCode, 404);

    // overview without a Vault: directions are Taska projects
    const response = await app.inject({ method: 'GET', url: '/api/hq/overview', cookies: ownerCookies });
    assert.equal(response.statusCode, 200, response.body);
    const overview = response.json() as HqOverview;
    assert.equal(overview.sources.vault.ok, false);
    assert.equal(overview.greetingName, 'HQ owner');
    assert.ok(overview.lists.today.some((task) => task.id === mine.id && task.overdueDays > 0));
    assert.ok(!JSON.stringify(overview).includes(withChecklist.id) || overview.pace.strip.some((mark) => mark.taskId === withChecklist.id));
    const direction = overview.directions.find((item) => item.id === 'project:HQ-Проект');
    assert.ok(direction, 'project becomes a direction');
    assert.ok(direction.cells.some((cell) => cell.taskId === theirs.id && cell.state === 'waiting'));

    // validation
    assert.equal((await action('not-a-uuid', { action: 'start', version: '1' })).statusCode, 400);
    assert.equal((await action(mine.id, { action: 'explode', version: mine.version })).statusCode, 400);
    assert.equal((await action(mine.id, { action: 'reschedule', version: mine.version, date: '2026-13-40' })).statusCode, 400);
    assert.equal((await action(randomUUID(), { action: 'start', version: '1' })).statusCode, 404);

    // start writes through updateTask: status, version and audit
    const started = await action(mine.id, { action: 'start', version: mine.version });
    assert.equal(started.statusCode, 200, started.body);
    assert.equal(started.json().task.status, 'in_progress');
    assert.notEqual(started.json().task.version, mine.version);
    assert.equal(started.json().task.deadline, '2026-01-10');
    assert.equal((await db.query("SELECT count(*)::int AS n FROM task_audit_events WHERE task_id = $1 AND action = 'updated'", [mine.id])).rows[0].n, 1);

    // stale version -> 409 with the current task, nothing written
    const stale = await action(mine.id, { action: 'plan', version: mine.version });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().current.status, 'in_progress');
    assert.equal((await db.query('SELECT status FROM tasks WHERE id = $1', [mine.id])).rows[0].status, 'in_progress');

    // reschedule counts as a later move in the overview and shows up in the MCP-style timeline diff
    const moved = await action(mine.id, { action: 'reschedule', version: started.json().task.version, date: '2026-01-14' });
    assert.equal(moved.statusCode, 200, moved.body);
    assert.equal(moved.json().task.deadline, '2026-01-14');
    const after = (await app.inject({ method: 'GET', url: '/api/hq/overview', cookies: ownerCookies })).json() as HqOverview;
    assert.equal(after.lists.inProgress.find((task) => task.id === mine.id)?.reschedules, 1);
    const page = { after: null, createdAt: null, limit: 50 };
    const history = await taskCollaboration(db, owner.userId, boardId, mine.id, { comments: page, timeline: page });
    const diffs = history!.timeline.flatMap((event: { changes: { field: string; from: string | null; to: string | null }[] }) => event.changes);
    assert.deepEqual(diffs.filter((change) => change.field === 'status'), [{ field: 'status', from: 'todo', to: 'in_progress' }]);
    assert.deepEqual(diffs.filter((change) => change.field === 'deadline').at(-1), { field: 'deadline', from: '2026-01-10', to: '2026-01-14' });
    assert.ok(history!.timeline.every((event: Record<string, unknown>) => !('before_data' in event) && !('after_data' in event)));

    // defer / plan / done
    const deferred = await action(mine.id, { action: 'defer', version: moved.json().task.version });
    assert.equal(deferred.json().task.status, 'waiting');
    const planned = await action(mine.id, { action: 'plan', version: deferred.json().task.version });
    assert.equal(planned.json().task.status, 'todo');
    const done = await action(mine.id, { action: 'done', version: planned.json().task.version });
    assert.equal(done.json().task.status, 'done');

    // incomplete checklist is not silently overridden
    const checklistVersion = String((await db.query('SELECT revision FROM tasks WHERE id = $1', [withChecklist.id])).rows[0].revision);
    const blocked = await action(withChecklist.id, { action: 'done', version: checklistVersion });
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().incompleteChecklist, 1);
  } finally {
    await app.close();
    await disabled.close();
    await db.query('DELETE FROM boards WHERE id = $1 OR owner_user_id = ANY($2)', [boardId, [owner.userId, other.userId]]);
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[owner.userId, other.userId]]);
    await db.end();
  }
});
