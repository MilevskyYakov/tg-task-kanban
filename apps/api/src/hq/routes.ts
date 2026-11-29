// HQ HTTP routes. Owner-only: anyone else (or HQ disabled) gets 404, as if the section did not exist.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import { createSession, sessionUserId, taskForBoard, userIdByTelegramId, TaskActionError, TaskConflictError, TaskVersionConflictError, ChecklistConfirmationError, updateTask, type Database, type TaskInput } from '../db.js';
import type { HqActionName, HqActionRequest, HqActionResponse, HqTaskStatus } from './contract.js';
import { isDateOnly, normalizeDeadline } from './dates.js';
import { hqOwnerId, loadOverview, ruleConfig } from './service.js';
import { LoginLinks, loginUrl } from './login-links.js';
import { telegramCall } from '../telegram.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION = /^[1-9]\d{0,18}$/;
const ACTIONS: readonly HqActionName[] = ['start', 'defer', 'plan', 'done', 'reschedule'];
const DEFER_REASON = 'Отложено из HQ';

const validCalendarDate = (value: string) => {
  if (!isDateOnly(value) || Number(value.slice(0, 4)) <= 0) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export function parseAction(body: unknown): HqActionRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'invalid body';
  const { action, version, date, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length) return 'unexpected fields';
  if (typeof action !== 'string' || !ACTIONS.includes(action as HqActionName)) return 'invalid action';
  if (typeof version !== 'string' || !VERSION.test(version)) return 'invalid version';
  if (action === 'reschedule') {
    if (typeof date !== 'string' || !validCalendarDate(date)) return 'invalid date';
    return { action, version, date };
  }
  if (date !== undefined) return 'date is only allowed for reschedule';
  return { action: action as HqActionName, version };
}

type Task = Record<string, any>;
const taskView = (task: Task, timezone: string, boardId: string): HqActionResponse['task'] => ({
  id: task.id, boardId, status: task.status as HqTaskStatus,
  deadline: normalizeDeadline(task.deadline_date ?? task.deadline, timezone), version: String(task.version ?? task.revision)
});

export function actionInput(action: HqActionRequest, current: Task, timezone: string): TaskInput | null {
  switch (action.action) {
    case 'start': return { status: 'in_progress' };
    case 'plan': return { status: 'todo' };
    case 'done': return { status: 'done' };
    case 'defer': return current.status === 'waiting' ? null : { status: 'waiting', waitReason: DEFER_REASON };
    case 'reschedule': return { deadlineDate: action.date!, deadlineTimezone: timezone };
  }
}

export function registerHq(app: FastifyInstance, config: Config, db: Database, notifyUnblocked: (taskId: string, kind: string) => Promise<unknown>) {
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not found' });
  const links = new LoginLinks();
  async function owner(request: FastifyRequest): Promise<string | null> {
    const ownerId = hqOwnerId(config);
    if (!ownerId) return null;
    const id = await sessionUserId(db, request.cookies.session, config.sessionSecret);
    return id !== null && String(id) === ownerId ? ownerId : null;
  }

  app.post<{ Body: { token?: unknown } }>('/api/hq/login', async (request, reply) => {
    const ownerId = hqOwnerId(config);
    const token = request.body?.token;
    const userId = ownerId && typeof token === 'string' ? links.redeem(token) : null;
    if (!userId || userId !== ownerId) return reply.code(401).send({ error: 'invalid or expired link' });
    const session = await createSession(db, userId, config.sessionMaxAgeSeconds, config.sessionSecret);
    reply.setCookie('session', session, { path: '/', httpOnly: true, secure: config.production, sameSite: 'strict', maxAge: config.sessionMaxAgeSeconds });
    return { ok: true };
  });

  app.get('/api/hq/overview', async (request, reply) => {
    const ownerId = await owner(request);
    if (!ownerId) return notFound(reply);
    reply.header('Cache-Control', 'no-store');
    return loadOverview(config, db, ownerId);
  });

  app.post<{ Params: { boardId: string; taskId: string } }>('/api/hq/boards/:boardId/tasks/:taskId/action', async (request, reply) => {
    const ownerId = await owner(request);
    if (!ownerId) return notFound(reply);
    const { boardId, taskId } = request.params;
    if (!UUID.test(boardId) || !UUID.test(taskId)) return reply.code(400).send({ error: 'invalid task reference' });
    const body = parseAction(request.body);
    if (typeof body === 'string') return reply.code(400).send({ error: body });
    const timezone = ruleConfig(config, ownerId, '').timezone;
    const current = await taskForBoard(db, ownerId, boardId, taskId);
    if (!current) return reply.code(404).send({ error: 'task not found' });
    const conflict = (task: Task | null) => reply.code(409).send({ error: 'version conflict', current: task && taskView(task, timezone, boardId) });
    if (String(current.version) !== body.version) return conflict(current);
    const input = actionInput(body, current, timezone);
    if (!input) return { ok: true, task: taskView(current, timezone, boardId) } satisfies HqActionResponse;
    let updated: Task | null;
    try { updated = await updateTask(db, ownerId, boardId, taskId, { ...input, expectedVersion: body.version }); }
    catch (error) {
      if (error instanceof TaskVersionConflictError) return conflict(await taskForBoard(db, ownerId, boardId, taskId));
      if (error instanceof ChecklistConfirmationError) return reply.code(409).send({ error: error.message, incompleteChecklist: error.count, current: taskView(current, timezone, boardId) });
      if (error instanceof TaskConflictError) return reply.code(409).send({ error: error.message, current: taskView(current, timezone, boardId) });
      if (error instanceof TaskActionError) return reply.code(403).send({ error: error.message });
      throw error;
    }
    if (!updated) return reply.code(403).send({ error: 'task action is not allowed' });
    await Promise.all((updated.unblockedTaskIds as string[]).map((id) => notifyUnblocked(id, 'unblocked')));
    return { ok: true, task: taskView(updated, timezone, boardId) } satisfies HqActionResponse;
  });

  /** Bot /hq in a private chat: the owner gets a one-time browser link, anyone else gets no answer (the section does not exist). */
  async function loginCommand(chatId: number, send: typeof telegramCall = telegramCall): Promise<'sent' | 'ignored' | 'failed'> {
    const ownerId = hqOwnerId(config);
    if (!ownerId || await userIdByTelegramId(db, chatId) !== ownerId) return 'ignored';
    const url = loginUrl(config.publicUrl, links.issue(ownerId));
    try {
      await send(config.botToken, 'sendMessage', { chat_id: chatId, text: 'Вход в HQ в браузере. Ссылка одноразовая и действует 10 минут.',
        reply_markup: { inline_keyboard: [[{ text: 'Открыть HQ', url }]] } });
      return 'sent';
    } catch { return 'failed'; }
  }
  return { links, loginCommand };
}
