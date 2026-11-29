import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateInitData } from './auth.js';
import { AssessmentError } from './assessment.js';
import { activateChatBoard, addChecklistItem, addTaskAttachment, addTaskComment, addTaskFileAttachment, boardForUser, boardMembers, boardsForUser, claimAssignmentNotification, connectChatBoard, createInvite, createProject, createRecurrence, createTask, deleteChecklistItem, finishAssignmentNotification, freezeChatBoard, incompleteChecklistCount, login, migrateChatBoard, pendingNotificationForTask, ProjectConflictError, projectsForBoard, recurrencesForBoard, redeemBoardLink, renameBoard, revokeInvites, saveTaskFilterState, sessionUser, sessionUserId, setTaskArchived, taskAttachmentFile, taskCollaboration, TaskActionError, TaskConflictError, taskFilterState, taskForBoard, tasksForAssignee, tasksForBoard, updateChecklistItem, updateProject, updateRecurrence, updateTask, updateTaskAndFuture, TaskVersionConflictError, type AttachmentInput, type Database, type RecurrenceInput, type TaskInput } from './db.js';
import type { Config } from './config.js';
import { isChatAdmin, telegramCall } from './telegram.js';
import { renderPublication, schedulesForBoard, updateSchedule, validTimezone as validPublicationTimezone, type PublicationKind, type PublicationSchedule } from './publications.js';
import { validTimezone } from './recurrence.js';
import { claimTask } from './db.js';
import { BoardAccessError, changePairInvite, createPairBoard, previewPairInvite, redeemPairInvite, removePairMember, setPairArchived } from './pair-boards.js';
import { sendBoardEntry, sendBotEntry, sendBotTutorial, sendGroupWelcome, type TutorialCallback } from './bot-entry.js';
import { taskInput } from './task-input.js';
import { recurrenceInput } from './recurrence-input.js';
import { ChecklistConfirmationError, SettingsConflictError } from './db.js';
import { registerMcp } from './mcp.js';
import { registerHq } from './hq/routes.js';
import { chatAccess, chatContext, createChatDirection, createChatLaunch, previewChatInvite, removeChatMember, resolveChatSchedules } from './chat-boards.js';
import { withBoardLock } from './db.js';
import { boardDeletionPreview, changeBoardDeletion, deletedBoards } from './board-deletion.js';

type ChatMemberUpdate = {
  date: number;
  chat: { id: number; title?: string; type: string };
  old_chat_member: { status: string; user: { is_bot: boolean } };
  new_chat_member: { status: string; user: { is_bot: boolean } };
};
type TelegramUpdate = { update_id: number; callback_query?: TutorialCallback; my_chat_member?: ChatMemberUpdate; message?: { message_id: number; chat: { id: number; type: string }; text?: string; migrate_to_chat_id?: number; migrate_from_chat_id?: number } };
type TaskPatchInput = TaskInput & { confirmIncompleteChecklist?: boolean };
const present = (status: string) => status === 'member' || status === 'administrator';
const revisionPattern = /^[1-9]\d*$/;

export function buildApp(config: Config, db: Database) {
  const app = Fastify({ logger: { serializers: { req: (request) => ({ method: request.method, url: request.url?.split('?')[0].replace(/^\/mcp.*$/, '/mcp').replace(/^(\/api\/mcp-connections)\/.*$/, '$1/:id') }) }, redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers.x-telegram-bot-api-secret-token', 'body.initData'] } });
  app.register(cookie);
  app.register(multipart);
  const attachmentFileLimits = { maxFileSize: 15 * 1024 * 1024, allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] };
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AssessmentError) return reply.code(error.status).send({ error: error.message });
    if (error instanceof TaskActionError) return reply.code(403).send({ error: error.message });
    if (error instanceof BoardAccessError) return reply.code(error.status).send({ error: error.message });
    if (error instanceof ChecklistConfirmationError) return reply.code(409).send({ error: error.message, incompleteChecklist: error.count });
    if (error instanceof SettingsConflictError) return reply.code(409).send({ error: error.message, current: error.current });
    if (request.url.startsWith('/mcp') || request.url.startsWith('/api/mcp-connections')) {
      request.log.error({ code: (error as {code?: string}).code }, 'MCP request failed');
      return reply.code((error as {statusCode?: number}).statusCode ?? 500).send({ error: 'Не удалось выполнить действие' });
    }
    request.log.error(error);
    return reply.code((error as {statusCode?: number}).statusCode ?? 500).send({ error: 'Не удалось выполнить действие' });
  });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  app.addHook('preHandler', async (request, reply) => {
    const params = request.params as {id?: string};
    if (request.url.startsWith('/api/boards/') && params.id && !uuid.test(params.id)) return reply.code(400).send({ error: 'invalid board id' });
  });
  const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  app.register(fastifyStatic, { root: publicDir });
  app.get('/health', async () => { await db.query('SELECT 1'); return { status: 'ok' }; });

  app.post<{Body: {initData?: string}}>('/api/auth/telegram', async (request, reply) => {
    try {
      const telegram = validateInitData(request.body?.initData ?? '', config.botToken, config.initDataMaxAgeSeconds);
      const session = await login(db, telegram, config.sessionMaxAgeSeconds, config.sessionSecret);
      reply.setCookie('session', session.token, { path: '/', httpOnly: true, secure: config.production, sameSite: 'strict', maxAge: config.sessionMaxAgeSeconds });
      return { ok: true, userId: session.userId };
    } catch (error) {
      request.log.warn({ reason: error instanceof Error ? error.message : 'unknown' }, 'Telegram authentication rejected');
      return reply.code(401).send({ error: 'invalid Telegram launch' });
    }
  });

  async function userId(request: {cookies: Record<string, string | undefined>}, reply: {code: (n: number) => {send: (v: unknown) => unknown}}) {
    const id = await sessionUserId(db, request.cookies.session, config.sessionSecret);
    if (!id) return reply.code(401).send({ error: 'authentication required' });
    return id;
  }
  app.get('/api/boards', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { boards: await boardsForUser(db, id) };
  });
  app.get('/api/boards/deleted', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return {boards: await deletedBoards(db, id, config.botToken)};
  });
  app.get<{Params: {id: string}}>('/api/boards/:id/deletion', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return boardDeletionPreview(db, id, request.params.id, config.botToken);
  });
  app.post<{Params: {id: string}; Body: {action?: unknown; requestId?: unknown; confirmation?: unknown}}>('/api/boards/:id/deletion', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const {action, requestId, confirmation} = request.body ?? {};
    if (typeof action !== 'string' || !['delete', 'restore'].includes(action) || typeof requestId !== 'string' || !uuid.test(requestId)
      || typeof confirmation !== 'string' || !/^[a-f0-9]{64}$/.test(confirmation))
      return reply.code(400).send({error: 'Проверьте действие и подтверждение состава данных'});
    return changeBoardDeletion(db, id, request.params.id, config.botToken, {action: action as 'delete' | 'restore', requestId, confirmation});
  });
  app.get<{Params: {id: string}}>('/api/boards/:id', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const board = await boardForUser(db, id, request.params.id);
    return board ?? reply.code(404).send({ error: 'board not found' });
  });
  app.post<{Body: {name?: unknown; requestId?: unknown}}>('/api/boards/pair', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
    const requestId = request.body?.requestId;
    if (!name || name.length > 120 || typeof requestId !== 'string' || !uuid.test(requestId)) return reply.code(400).send({ error: 'Укажите название доски от 1 до 120 символов и корректный идентификатор запроса' });
    return createPairBoard(db, id, name, requestId);
  });
  app.post<{Body: {token?: unknown}}>('/api/board-links/preview', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const token = request.body?.token;
    if (typeof token !== 'string' || !/^pair_[A-Za-z0-9_-]{32}$/.test(token)) return reply.code(400).send({ error: 'Приглашение больше не действует' });
    return await previewPairInvite(db, id, token) ?? reply.code(404).send({ error: 'Приглашение больше не действует' });
  });
  app.post<{Params: {id: string}, Body: {archived?: unknown}}>('/api/boards/:id/archive', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    if (typeof request.body?.archived !== 'boolean') return reply.code(400).send({ error: 'archived must be boolean' });
    return setPairArchived(db, id, request.params.id, request.body.archived);
  });
  app.delete<{Params: {id: string}, Body: {participantId?: unknown}}>('/api/boards/:id/participant', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const participantId = request.body?.participantId;
    if (typeof participantId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(participantId) || participantId === id) return reply.code(400).send({ error: 'invalid participant id' });
    return removePairMember(db, id, request.params.id, participantId);
  });
  app.post<{Params: {id: string}}>('/api/boards/:id/leave', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return removePairMember(db, id, request.params.id, id);
  });
  app.get<{Params: {id: string}}>('/api/boards/:id/chat', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return chatContext(db, id, request.params.id, config.botToken);
  });
  app.post<{Params: {id: string}}>('/api/boards/:id/chat/link', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const token = await createChatLaunch(db, id, request.params.id, config.botToken);
    return {url: `https://t.me/${config.botUsername}?startapp=${encodeURIComponent(token)}`};
  });
  app.post<{Params: {id: string}, Body: {name?: unknown; requestId?: unknown; memberVersion?: unknown; memberIds?: unknown}}>('/api/boards/:id/chat/boards', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const { name, requestId, memberVersion, memberIds } = request.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 || typeof requestId !== 'string' || !uuid.test(requestId)
      || (memberVersion !== undefined && (typeof memberVersion !== 'string' || !/^\d+$/.test(memberVersion)))
      || (memberIds !== undefined && (!Array.isArray(memberIds) || memberIds.some(value => typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)))))
      return reply.code(400).send({ error: 'Укажите название и корректное подтверждение участников' });
    const result = await createChatDirection(db, id, request.params.id, config.botToken, { name: name.trim(), requestId, memberVersion: memberVersion as string | undefined, memberIds: memberIds as string[] | undefined });
    return boardForUser(db, id, result.id);
  });
  app.delete<{Params: {id: string; memberId: string}}>('/api/boards/:id/chat/members/:memberId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    if (!/^[1-9]\d{0,18}$/.test(request.params.memberId) || BigInt(request.params.memberId) > 9223372036854775807n) return reply.code(400).send({ error: 'Некорректный участник' });
    return removeChatMember(db, id, request.params.id, request.params.memberId, config.botToken);
  });
  app.post<{Params: {id: string}; Body: {dailySourceId: string; weeklySourceId: string; scheduleVersion: string}}>('/api/boards/:id/chat/schedules/resolve', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const input = request.body;
    if (!input || typeof input.dailySourceId !== 'string' || !uuid.test(input.dailySourceId) || typeof input.weeklySourceId !== 'string' || !uuid.test(input.weeklySourceId)
      || typeof input.scheduleVersion !== 'string' || !/^[a-f0-9]{64}$/.test(input.scheduleVersion)) return reply.code(400).send({error: 'Выберите расписания'});
    return resolveChatSchedules(db, id, request.params.id, config.botToken, input);
  });
  app.post<{Body: {token?: unknown}}>('/api/chat-invites/preview', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const token = request.body?.token;
    if (typeof token !== 'string' || !/^invite_[A-Za-z0-9_-]{32}$/.test(token)) return reply.code(400).send({ error: 'Приглашение недействительно' });
    return await previewChatInvite(db, token) ?? reply.code(404).send({ error: 'Приглашение недействительно' });
  });
  app.post<{Body: {token?: string; acceptedHistory?: boolean; acceptedAccess?: boolean}}>('/api/board-links/redeem', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const token = request.body?.token;
    if (typeof token !== 'string' || !token || token.length > 128) return reply.code(400).send({ error: 'invalid board link' });
    if (token.startsWith('pair_') && !/^pair_[A-Za-z0-9_-]{32}$/.test(token)) return reply.code(400).send({ error: 'invalid board link' });
    const board = token.startsWith('pair_') ? await redeemPairInvite(db, id, token, request.body.acceptedHistory === true) : await redeemBoardLink(db, id, token, request.body.acceptedAccess === true, config.botToken);
    return board ?? reply.code(404).send({ error: 'board link is invalid or revoked' });
  });
  app.post<{Params: {id: string}, Body: {name?: string}}>('/api/boards/:id/activate', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const board = await boardForUser(db, user.id, request.params.id);
    const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
    if (!board || board.type !== 'chat') return reply.code(404).send({ error: 'board not found' });
    if (!name || name.length > 120) return reply.code(400).send({ error: 'name must contain 1-120 characters' });
    if (!await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id)) return reply.code(403).send({ error: 'Telegram chat admin required' });
    return await activateChatBoard(db, user.id, request.params.id, name) ?? reply.code(409).send({ error: 'Доска заморожена. Верните бота в группу.' });
  });
  app.get<{Params: {id: string}}>('/api/boards/:id/setup', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const board = await boardForUser(db, user.id, request.params.id);
    if (!board || board.type !== 'chat') return reply.code(404).send({ error: 'board not found' });
    const canActivate = board.status === 'draft' && await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id);
    return { board, canActivate };
  });
  app.get('/api/bot-entry', async (_request, reply) => reply.header('Cache-Control', 'no-store').send({ botUrl: `https://t.me/${config.botUsername}?start=landing`, groupUrl: `https://t.me/${config.botUsername}?startgroup=tasks` }));
  app.get<{Params: {id: string}}>('/api/boards/:id/entry', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const board = await boardForUser(db, id, request.params.id);
    if (!board || !['chat', 'pair'].includes(board.type) || !['active', 'archived'].includes(board.status)) return reply.code(404).send({ error: 'Доска недоступна. Откройте доступную вам общую доску.' });
    return reply.header('Cache-Control', 'no-store').send({ botUrl: `https://t.me/${config.botUsername}?start=entry_${board.id}` });
  });
  app.post<{Params: {id: string}}>('/api/boards/:id/invites', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const board = await boardForUser(db, user.id, request.params.id);
    if (!board || !['chat', 'pair'].includes(board.type)) return reply.code(404).send({ error: 'board not found' });
    if (board.type === 'chat' && !await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id)) return reply.code(403).send({ error: 'Telegram chat admin required' });
    const token = board.type === 'pair' ? await changePairInvite(db, user.id, board.id) : await createInvite(db, user.id, board.id, config.botToken);
    return token ? { url: `https://t.me/${config.botUsername}?startapp=${encodeURIComponent(token)}` } : reply.code(404).send({ error: 'board not found' });
  });
  app.delete<{Params: {id: string}}>('/api/boards/:id/invites', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const board = await boardForUser(db, user.id, request.params.id);
    if (board?.type === 'pair') { await changePairInvite(db, user.id, board.id, true); return { revoked: true }; }
    if (!board || board.type !== 'chat') return reply.code(404).send({ error: 'board not found' });
    if (!await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id)) return reply.code(403).send({ error: 'Telegram chat admin required' });
    return { revoked: await revokeInvites(db, user.id, request.params.id, config.botToken) };
  });
  const validNameExpected = (expected: unknown) => expected === undefined || Boolean(expected && typeof expected === 'object'
    && Object.keys(expected).length === 1 && typeof (expected as {name?: unknown}).name === 'string');
  app.patch<{Params: {id: string}, Body: {name?: string; expected?: {name: string}}}>('/api/boards/:id', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const name = typeof request.body?.name === 'string' ? request.body.name.trim() : undefined;
    if (!name || name.length > 120) return reply.code(400).send({ error: 'name must contain 1-120 characters' });
    if (!validNameExpected(request.body.expected)) return reply.code(400).send({ error: 'invalid expected name' });
    const board = await boardForUser(db, user.id, request.params.id);
    if (board?.type === 'chat' && !await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id)) return reply.code(403).send({ error: 'Telegram chat admin required' });
    const renamed = await renameBoard(db, user.id, request.params.id, name, request.body.expected);
    return renamed ?? reply.code(404).send({ error: 'board not found' });
  });

  const scheduleInput = (body: Partial<Omit<PublicationSchedule, 'kind'>> | undefined, partial = false) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return 'invalid schedule';
    if ((!partial || 'enabled' in body) && typeof body.enabled !== 'boolean') return 'enabled must be boolean';
    if ((!partial || 'weekdays' in body) && (!Array.isArray(body.weekdays) || !body.weekdays.length || body.weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7))) return 'invalid weekdays';
    if ((!partial || 'local_time' in body) && (typeof body.local_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.local_time))) return 'invalid local time';
    if ((!partial || 'timezone' in body) && (typeof body.timezone !== 'string' || !body.timezone || !validPublicationTimezone(body.timezone))) return 'invalid timezone';
    if ((!partial || 'included_statuses' in body) && (!Array.isArray(body.included_statuses) || body.included_statuses.some((status) => !['todo', 'in_progress', 'waiting', 'done'].includes(status)))) return 'invalid statuses';
    if ('included_board_ids' in body && (!Array.isArray(body.included_board_ids) || body.included_board_ids.some(id => typeof id !== 'string' || !uuid.test(id)) || new Set(body.included_board_ids).size !== body.included_board_ids.length)) return 'invalid board selection';
    return body;
  };
  app.get<{Params: {id: string}}>('/api/boards/:id/publications', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const board = await boardForUser(db, id, request.params.id);
    if (board?.type !== 'chat') return reply.code(404).send({ error: 'chat board not found' });
    const deliveries = (await db.query(`SELECT r.id, r.kind, r.local_date::text, r.sent_parts, jsonb_array_length(r.messages) AS total_parts
      FROM publication_runs r JOIN boards b ON b.id = r.board_id WHERE b.chat_root_id = $1 AND r.status = 'uncertain' ORDER BY r.local_date DESC`, [board.chat_root_id])).rows;
    return { schedules: await schedulesForBoard(db, id, request.params.id), deliveries };
  });
  app.put<{Params: {id: string; kind: PublicationKind}, Body: Partial<Omit<PublicationSchedule, 'kind'>> & {expected?: Record<string, unknown>}}>('/api/boards/:id/publications/:kind', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const board = await boardForUser(db, user.id, request.params.id);
    if (!board || board.type !== 'chat' || !['daily', 'weekly'].includes(request.params.kind)) return reply.code(404).send({ error: 'publication not found' });
    if (board.status !== 'active') return reply.code(403).send({ error: 'board is read-only' });
    if (!await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id)) return reply.code(403).send({ error: 'Telegram chat admin required' });
    const { expected, ...changes } = request.body ?? {};
    const fields = ['enabled','weekdays','local_time','timezone','included_statuses','included_board_ids'];
    if (expected !== undefined && (!expected || typeof expected !== 'object' || Array.isArray(expected)
      || !Object.keys(changes).length || Object.keys(changes).some((key) => !fields.includes(key))
      || JSON.stringify(Object.keys(expected).sort()) !== JSON.stringify(Object.keys(changes).sort())
      || typeof scheduleInput(expected, true) === 'string')) return reply.code(400).send({ error: 'invalid expected schedule' });
    if (expected !== undefined && Array.isArray(changes.included_statuses) && !changes.included_statuses.length) return reply.code(400).send({ error: 'invalid statuses' });
    const input = scheduleInput(changes, expected !== undefined); if (typeof input === 'string') return reply.code(400).send({ error: input });
    return await updateSchedule(db, board.id, request.params.kind, input, expected, user.id, config.botToken) ?? reply.code(403).send({ error: 'publication is not writable' });
  });
  app.post<{Params: {id: string; kind: PublicationKind}, Body: Omit<PublicationSchedule, 'kind'>}>('/api/boards/:id/publications/:kind/preview', async (request, reply) => {
    const user = await sessionUser(db, request.cookies.session, config.sessionSecret);
    if (!user) return reply.code(401).send({ error: 'authentication required' });
    const board = await boardForUser(db, user.id, request.params.id);
    if (!board || board.type !== 'chat' || !['daily', 'weekly'].includes(request.params.kind)) return reply.code(404).send({ error: 'publication not found' });
    if (!await isChatAdmin(config.botToken, board.telegram_chat_id, user.telegram_id)) return reply.code(403).send({ error: 'Telegram chat admin required' });
    const input = scheduleInput(request.body); if (typeof input === 'string') return reply.code(400).send({ error: input });
    return withBoardLock(db, board.id, async client => {
      await chatAccess(client, user.id, board.id, config.botToken);
      return { messages: await renderPublication(client, board.id, request.params.kind, input.included_statuses!, config.botUsername, input.timezone!, new Date(), input.included_board_ids) };
    });
  });

  app.get('/api/tasks/mine', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { tasks: await tasksForAssignee(db, id) };
  });
  app.get<{Params: {id: string}}>('/api/boards/:id/members', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { members: await boardMembers(db, id, request.params.id) };
  });
  app.get<{Params: {id: string}}>('/api/boards/:id/task-filters', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { filters: await taskFilterState(db, id, request.params.id) };
  });
  app.put<{Params: {id: string}, Body: {filters?: unknown}}>('/api/boards/:id/task-filters', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const filters = request.body?.filters;
    if (!filters || typeof filters !== 'object' || Array.isArray(filters) || JSON.stringify(filters).length > 2000) return reply.code(400).send({ error: 'invalid filters' });
    const saved = await saveTaskFilterState(db, id, request.params.id, filters);
    return saved ? { filters: saved } : reply.code(404).send({ error: 'board not found' });
  });
  app.get<{Params: {id: string}, Querystring: {archived?: string}}>('/api/boards/:id/projects', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { projects: await projectsForBoard(db, id, request.params.id, request.query.archived === 'true') };
  });
  app.post<{Params: {id: string}, Body: {name?: string}}>('/api/boards/:id/projects', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const name = request.body?.name?.trim();
    if (!name || name.length > 120) return reply.code(400).send({ error: 'name must contain 1-120 characters' });
    const project = await createProject(db, id, request.params.id, name);
    return project ?? reply.code(404).send({ error: 'board not found' });
  });
  app.patch<{Params: {id: string; projectId: string}, Body: {name?: string; archived?: boolean; expected?: {name: string}}}>('/api/boards/:id/projects/:projectId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const name = typeof request.body?.name === 'string' ? request.body.name.trim() : undefined;
    if (request.body?.name !== undefined && (!name || name.length > 120)) return reply.code(400).send({ error: 'name must contain 1-120 characters' });
    if (!validNameExpected(request.body?.expected) || (request.body?.expected !== undefined && (!name || request.body.archived !== undefined))) return reply.code(400).send({ error: 'invalid expected name' });
    if (request.body?.archived !== undefined && typeof request.body.archived !== 'boolean') return reply.code(400).send({ error: 'archived must be boolean' });
    if (name === undefined && request.body?.archived === undefined) return reply.code(400).send({ error: 'project change is required' });
    let project;
    try { project = await updateProject(db, id, request.params.id, request.params.projectId, { name, archived: request.body.archived, expected: request.body.expected }); }
    catch (error) {
      if (error instanceof ProjectConflictError) return reply.code(409).send({ error: error.message });
      throw error;
    }
    return project ?? reply.code(404).send({ error: 'project not found' });
  });
  app.get<{Params: {id: string}, Querystring: {archived?: string}}>('/api/boards/:id/tasks', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { tasks: await tasksForBoard(db, id, request.params.id, request.query.archived === 'true') };
  });
  app.get<{Params: {id: string; taskId: string}}>('/api/boards/:id/tasks/:taskId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    if (!await boardForUser(db, id, request.params.id)) return reply.code(403).send({ error: 'task access forbidden' });
    return await taskForBoard(db, id, request.params.id, request.params.taskId) ?? reply.code(404).send({ error: 'task not found' });
  });

  const sendTaskNotification = async (taskId: string, kind = 'assignment') => {
    const notificationId = await pendingNotificationForTask(db, taskId, kind);
    if (!notificationId) return null;
    const notification = await claimAssignmentNotification(db, notificationId);
    if (!notification) return null;
    try {
      const text = notification.kind === 'unblocked' ? `Задача разблокирована: ${notification.title}` : `Вам назначена задача: ${notification.title}`;
      await telegramCall(config.botToken, 'sendMessage', { chat_id: notification.telegram_id, text });
      await finishAssignmentNotification(db, notificationId); return null;
    } catch (error) {
      await finishAssignmentNotification(db, notificationId, error instanceof Error ? error.message : 'Telegram delivery failed');
      return 'Задача сохранена, но уведомление не доставлено';
    }
  };
  app.post<{Params: {id: string}, Body: TaskInput}>('/api/boards/:id/tasks', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const input = taskInput(request.body); if (typeof input === 'string') return reply.code(400).send({ error: input });
    let task;
    try { task = await createTask(db, id, request.params.id, input); }
    catch (error) {
      if (error instanceof TaskActionError) return reply.code(403).send({ error: error.message });
      if (error instanceof TaskConflictError) return reply.code(409).send({ error: error.message });
      throw error;
    }
    if (!task) return reply.code(404).send({ error: 'board, project or assignee not found' });
    return { ...task, notificationWarning: input.notifyAssignee ? await sendTaskNotification(task.id) : null };
  });
  app.post<{Params: {id: string; taskId: string}}>('/api/boards/:id/tasks/:taskId/claim', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(request.params.id) || !uuid.test(request.params.taskId)) return reply.code(400).send({ error: 'invalid task reference' });
    try {
      const result = await claimTask(db, id, request.params.id, request.params.taskId);
      if (!result) return reply.code(404).send({ error: 'Задача не найдена' });
      const task = await taskForBoard(db, id, request.params.id, request.params.taskId);
      if (result.claimed && !task) return reply.code(403).send({ error: 'Задача больше недоступна' });
      return result.claimed ? task : reply.code(409).send({ error: 'Задача уже назначена или больше не входит в бэклог', task });
    } catch (error) {
      if (error instanceof TaskActionError) return reply.code(403).send({ error: error.message });
      throw error;
    }
  });
  app.patch<{Params: {id: string; taskId: string}, Querystring: {scope?: string}, Body: TaskPatchInput}>('/api/boards/:id/tasks/:taskId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const input = taskInput(request.body, true, { deferBlockerValidation: true }); if (typeof input === 'string') return reply.code(400).send({ error: input });
    if (request.body?.expectedVersion !== undefined && (typeof request.body.expectedVersion !== 'string' || !revisionPattern.test(request.body.expectedVersion))) {
      return reply.code(400).send({ error: 'invalid expected version' });
    }
    const patch = { ...input, expectedVersion: request.body?.expectedVersion };

    let task;
    try {
      task = request.query.scope === 'future'
        ? await updateTaskAndFuture(db, id, request.params.id, request.params.taskId, patch)
        : await updateTask(db, id, request.params.id, request.params.taskId, patch);
    } catch (error) {
      if (error instanceof TaskVersionConflictError) {
        // Return the current server state so the client can show both versions and choose
        // instead of silently overwriting (issue #129).
        const current = await taskForBoard(db, id, request.params.id, request.params.taskId);
        return reply.code(409).send({ error: 'version conflict', expectedVersion: error.expectedVersion, task: current });
      }
      if (error instanceof ChecklistConfirmationError) return reply.code(409).send({ error: error.message, incompleteChecklist: error.count });
      if (error instanceof TaskConflictError) return reply.code(409).send({ error: error.message });
      if (error instanceof TaskActionError) return reply.code(403).send({ error: error.message });
      throw error;
    }
    if (!task) return reply.code(403).send({ error: 'task action is not allowed' });
    const warnings = await Promise.all([
      ...(input.notifyAssignee ? [sendTaskNotification(task.id)] : []),
      ...task.unblockedTaskIds.map((taskId: string) => sendTaskNotification(taskId, 'unblocked'))
    ]);
    return { ...task, notificationWarning: warnings.find(Boolean) ?? null };
  });
  app.delete<{Params: {id: string; taskId: string}}>('/api/boards/:id/tasks/:taskId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return await setTaskArchived(db, id, request.params.id, request.params.taskId, true)
      ? { archived: true } : reply.code(403).send({ error: 'Задача недоступна' });
  });
  app.post<{Params: {id: string; taskId: string}}>('/api/boards/:id/tasks/:taskId/reopen', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return await setTaskArchived(db, id, request.params.id, request.params.taskId, false)
      ? { archived: false } : reply.code(403).send({ error: 'Задача недоступна' });
  });

  app.get<{Params: {id: string; taskId: string}}>('/api/boards/:id/tasks/:taskId/collaboration', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return await taskCollaboration(db, id, request.params.id, request.params.taskId) ?? reply.code(404).send({ error: 'task not found' });
  });
  app.post<{Params: {id: string; taskId: string}, Body: {body?: string}}>('/api/boards/:id/tasks/:taskId/comments', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const body = request.body?.body?.trim();
    if (!body || body.length > 4000) return reply.code(400).send({ error: 'comment must contain 1-4000 characters' });
    return await addTaskComment(db, id, request.params.id, request.params.taskId, body) ?? reply.code(404).send({ error: 'task not found' });
  });
  app.post<{Params: {id: string; taskId: string}, Body: {text?: string}}>('/api/boards/:id/tasks/:taskId/checklist', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const text = request.body?.text?.trim();
    if (!text || text.length > 500) return reply.code(400).send({ error: 'checklist text must contain 1-500 characters' });
    return await addChecklistItem(db, id, request.params.id, request.params.taskId, text) ?? reply.code(403).send({ error: 'checklist action is not allowed' });
  });
  app.patch<{Params: {id: string; taskId: string; itemId: string}, Body: {text?: string; completed?: boolean; position?: number}}>('/api/boards/:id/tasks/:taskId/checklist/:itemId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const text = request.body?.text?.trim();
    if (request.body?.text !== undefined && (!text || text.length > 500)) return reply.code(400).send({ error: 'checklist text must contain 1-500 characters' });
    if (request.body?.completed !== undefined && typeof request.body.completed !== 'boolean') return reply.code(400).send({ error: 'completed must be boolean' });
    if (request.body?.position !== undefined && (!Number.isInteger(request.body.position) || request.body.position < 0)) return reply.code(400).send({ error: 'position must be a non-negative integer' });
    return await updateChecklistItem(db, id, request.params.id, request.params.taskId, request.params.itemId, { ...request.body, text }) ?? reply.code(403).send({ error: 'checklist action is not allowed' });
  });
  app.delete<{Params: {id: string; taskId: string; itemId: string}}>('/api/boards/:id/tasks/:taskId/checklist/:itemId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return await deleteChecklistItem(db, id, request.params.id, request.params.taskId, request.params.itemId) ? { deleted: true } : reply.code(403).send({ error: 'checklist action is not allowed' });
  });
  app.post<{Params: {id: string; taskId: string}, Body: AttachmentInput}>('/api/boards/:id/tasks/:taskId/attachments', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const input = request.body;
    if (input?.kind === 'url') {
      try { const url = new URL(input.url ?? ''); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); input.url = url.toString(); }
      catch { return reply.code(400).send({ error: 'valid HTTP(S) URL is required' }); }
    } else if (input?.kind === 'telegram') {
      if (!input.telegramFileId || !input.telegramFileUniqueId || input.telegramFileId.length > 1024 || input.telegramFileUniqueId.length > 256) return reply.code(400).send({ error: 'Telegram file metadata is required' });
    } else return reply.code(400).send({ error: 'attachment kind must be url or telegram' });
    return await addTaskAttachment(db, id, request.params.id, request.params.taskId, input) ?? reply.code(404).send({ error: 'task not found' });
  });
  app.post<{Params: {id: string; taskId: string}}>('/api/boards/:id/tasks/:taskId/attachments/file', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const requestId = request.headers['x-upload-id'];
    if (requestId !== undefined && (typeof requestId !== 'string' || !uuid.test(requestId))) return reply.code(400).send({ error: 'invalid upload id' });
    const file = await request.file({ limits: { fileSize: attachmentFileLimits.maxFileSize } }).catch(() => undefined);
    if (!file) return reply.code(400).send({ error: 'multipart/form-data with a file is required' });
    if (!attachmentFileLimits.allowedMimeTypes.includes(file.mimetype)) return reply.code(415).send({ error: 'Поддерживаются только изображения PNG, JPEG, WebP и GIF' });
    let buffer: Buffer;
    try { buffer = await file.toBuffer(); }
    catch { return reply.code(413).send({ error: `Файл больше ${attachmentFileLimits.maxFileSize / (1024 * 1024)} МБ` }); }
    try {
      const saved = await addTaskFileAttachment(db, id, request.params.id, request.params.taskId,
        { data: buffer, fileName: (file.filename || 'image').slice(0, 200), mimeType: file.mimetype, fileSize: buffer.length, requestId });
      return saved ?? reply.code(404).send({ error: 'task not found' });
    } catch (error) {
      if (error instanceof TaskConflictError) return reply.code(409).send({ error: error.message });
      throw error;
    }
  });
  app.get<{Params: {id: string; taskId: string; attachmentId: string}}>('/api/boards/:id/tasks/:taskId/attachments/:attachmentId/file', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const file = await taskAttachmentFile(db, id, request.params.id, request.params.taskId, request.params.attachmentId);
    if (!file?.file_data) return reply.code(404).send({ error: 'attachment not found' });
    return reply.code(200).header('content-type', file.mime_type ?? 'application/octet-stream')
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.file_name ?? 'image')}`)
      .send(file.file_data);
  });

  app.get<{Params: {id: string}}>('/api/boards/:id/recurrences', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    return { recurrences: await recurrencesForBoard(db, id, request.params.id) };
  });
  app.post<{Params: {id: string}, Body: RecurrenceInput}>('/api/boards/:id/recurrences', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const input = recurrenceInput(request.body); if (typeof input === 'string') return reply.code(400).send({ error: input });
    const recurrence = await createRecurrence(db, id, request.params.id, input);
    return recurrence ?? reply.code(404).send({ error: 'board, project or assignee not found' });
  });
  app.patch<{Params: {id: string; recurrenceId: string}, Body: Partial<RecurrenceInput> & {paused?: boolean; archived?: boolean}}>('/api/boards/:id/recurrences/:recurrenceId', async (request, reply) => {
    const id = await userId(request, reply); if (typeof id !== 'string') return id;
    const input = recurrenceInput(request.body as RecurrenceInput, true); if (typeof input === 'string') return reply.code(400).send({ error: input });
    const recurrence = await updateRecurrence(db, id, request.params.id, request.params.recurrenceId, { ...input, paused: request.body.paused, archived: request.body.archived });
    return recurrence ?? reply.code(403).send({ error: 'recurrence action is not allowed' });
  });

  const hq = registerHq(app, config, db, sendTaskNotification);
  app.post<{Body: TelegramUpdate}>('/api/telegram/webhook', async (request, reply) => {
    if (request.headers['x-telegram-bot-api-secret-token'] !== config.webhookSecret) return reply.code(401).send({ error: 'invalid webhook secret' });
    const update = request.body;
    if (!update || !Number.isSafeInteger(update.update_id)) return reply.code(400).send({ error: 'invalid update' });
    if (update.callback_query !== undefined) {
      const callback = update.callback_query;
      if (!callback || typeof callback.id !== 'string' || !callback.id.length || callback.id.length > 256 ||
        !Number.isSafeInteger(callback.from?.id) || callback.from.id <= 0) return reply.code(400).send({ error: 'invalid callback' });
      const delivery = await sendBotTutorial(db, config, callback);
      if (delivery === 'uncertain' || delivery === 'failed') request.log.warn({ delivery }, 'Bot tutorial edit not confirmed; restart via /help');
      // Button failures must not cause an automatic edit/retry loop or extra messages.
      return { ok: delivery === 'sent' || delivery === 'skipped', delivery };
    }
    const deliveryResult = (delivery: string) => {
      if (delivery === 'failed' || delivery === 'sending') {
        request.log.warn({ delivery }, 'Bot entry delivery requires retry');
        return reply.code(503).send({ ok: false, delivery });
      }
      if (delivery === 'uncertain') request.log.error({ delivery }, 'Bot entry delivery unconfirmed; automatic resend blocked');
      return { ok: delivery !== 'uncertain', delivery };
    };
    if (update.message && (!Number.isSafeInteger(update.message.chat?.id) ||
      (update.message.migrate_to_chat_id !== undefined && !Number.isSafeInteger(update.message.migrate_to_chat_id)) ||
      (update.message.migrate_from_chat_id !== undefined && !Number.isSafeInteger(update.message.migrate_from_chat_id)))) return reply.code(400).send({ error: 'invalid message' });
    if (update.message?.chat.type === 'private' && typeof update.message.text === 'string') {
      const hqCommand = /^\/hq(?:@([A-Za-z0-9_]+))?(?:\s|$)/.exec(update.message.text);
      if (hqCommand && (!hqCommand[1] || hqCommand[1].toLowerCase() === config.botUsername.toLowerCase())) {
        const delivery = await hq.loginCommand(update.message.chat.id);
        if (delivery === 'failed') request.log.warn({ delivery }, 'HQ login link not delivered; owner can repeat /hq');
        return { ok: true, delivery };
      }
      const command = /^\/(start|help)(?:@([A-Za-z0-9_]+))?(?:\s|$)/.exec(update.message.text);
      if (command && (!command[2] || command[2].toLowerCase() === config.botUsername.toLowerCase())) {
        if (!Number.isSafeInteger(update.message.message_id) || update.message.message_id <= 0) return reply.code(400).send({ error: 'invalid message id' });
        const payload = update.message.text.slice(command[0].length).trim();
        if (command[1] === 'start' && payload.startsWith('entry_')) {
          const boardId = payload.slice('entry_'.length);
          return deliveryResult(await sendBoardEntry(db, config, update.message.message_id, update.message.chat.id, uuid.test(boardId) ? boardId : null));
        }
        return deliveryResult(await sendBotEntry(db, config, update.message.message_id, update.message.chat.id, command[1] === 'help'));
      }
    }
    if (update.message?.migrate_to_chat_id) await migrateChatBoard(db, update.message.chat.id, update.message.migrate_to_chat_id);
    if (update.message?.migrate_from_chat_id) await migrateChatBoard(db, update.message.migrate_from_chat_id, update.message.chat.id);
    const member = update.my_chat_member;
    if (!member) return { ok: true };
    if (!Number.isSafeInteger(member.chat?.id) || !Number.isSafeInteger(member.date) || typeof member.old_chat_member?.status !== 'string' || typeof member.new_chat_member?.status !== 'string') return reply.code(400).send({ error: 'invalid member update' });
    if (!member.new_chat_member.user?.is_bot || !['group', 'supergroup'].includes(member.chat.type)) return { ok: true };
    if (present(member.old_chat_member.status) && !present(member.new_chat_member.status)) {
      await freezeChatBoard(db, member.chat.id, update.update_id, member.date);
    } else if (!present(member.old_chat_member.status) && present(member.new_chat_member.status)) {
      await connectChatBoard(db, member.chat.id, typeof member.chat.title === 'string' ? member.chat.title.trim().slice(0, 120) || 'Доска чата' : 'Доска чата', update.update_id, member.date);
      return deliveryResult(await sendGroupWelcome(db, config, member.chat.id));
    }
    return { ok: true };
  });


  registerMcp(app, config, db, sendTaskNotification);
  app.setNotFoundHandler((request, reply) => /^\/(api|health)(\/|\?|$)/.test(request.url) || request.url.startsWith('/mcp') ? reply.code(404).send({ error: 'not found' }) : reply.sendFile('index.html'));
  return app;
}
