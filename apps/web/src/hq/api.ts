import { api, ApiError, json } from '../api';
import type { HqActionRequest, HqActionResponse, HqOverview } from './contract';

export class HqHttpError extends Error {
  constructor(readonly status: number, message: string, readonly incompleteChecklist: number | null = null) {
    super(message);
  }
}

async function hqRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...init });
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    let incompleteChecklist: number | null = null;
    try {
      const body = await response.json() as { error?: string; incompleteChecklist?: number };
      if (body.error) message = body.error;
      if (typeof body.incompleteChecklist === 'number') incompleteChecklist = body.incompleteChecklist;
    } catch { /* non-JSON error body */ }
    throw new HqHttpError(response.status, message, incompleteChecklist);
  }
  return response.json() as Promise<T>;
}

let session: Promise<void> | undefined;
let loginRejected = false;

export const inTelegram = (): boolean => Boolean(window.Telegram?.WebApp?.initData);
/** true after a browser login link was refused (expired or already used). */
export const wasLoginRejected = (): boolean => loginRejected;

/** One-time browser link from the bot (/hq): ?login=<token>. The token leaves the URL and history before it is sent. */
async function redeemLoginLink(token: string): Promise<void> {
  history.replaceState(history.state, '', location.pathname);
  try { await api('/api/hq/login', json('POST', { token })); }
  catch (error) {
    if (error instanceof ApiError && error.status === 401) { loginRejected = true; return; } // an older cookie may still work
    throw error;
  }
}

/** Telegram: initData -> session cookie (as in the app). Browser: a login link if present, otherwise the existing cookie. */
export function ensureSession(): Promise<void> {
  const initData = window.Telegram?.WebApp?.initData;
  const token = initData ? null : new URLSearchParams(location.search).get('login');
  if (!initData && !token) return Promise.resolve();
  session ??= (initData ? api('/api/auth/telegram', json('POST', { initData })).then(() => undefined) : redeemLoginLink(token!)).catch((error: unknown) => {
    session = undefined;
    throw error;
  });
  return session;
}

export async function fetchOverview(): Promise<HqOverview> {
  await ensureSession();
  return hqRequest<HqOverview>('/api/hq/overview');
}

export async function postAction(boardId: string, taskId: string, body: HqActionRequest): Promise<HqActionResponse> {
  await ensureSession();
  return hqRequest<HqActionResponse>(`/api/hq/boards/${encodeURIComponent(boardId)}/tasks/${encodeURIComponent(taskId)}/action`, json('POST', body));
}

/** Opens the task in the regular Taska task view (same deep link the bot uses: start param task_<board>_<task>). */
export const taskLink = (boardId: string, taskId: string): string => `/?startapp=task_${boardId}_${taskId}`;

/** Outside Telegram: open the task in a new browser tab. The tab is opened synchronously so popup blockers allow it. */
export function openTaskInNewTab(boardId: string, taskId: string): void {
  const tab = window.open('about:blank', '_blank');
  const go = (url: string) => {
    if (!tab) { window.open(url, '_blank', 'noopener'); return; }
    tab.opener = null;
    tab.location.href = url;
  };
  telegramTaskLink(boardId, taskId).then(go, () => go(new URL(taskLink(boardId, taskId), location.origin).href));
}

/** Outside Telegram the task view needs the Mini App: open the same deep link through the bot. */
export async function telegramTaskLink(boardId: string, taskId: string): Promise<string> {
  const { botUrl } = await api<{ botUrl: string }>('/api/bot-entry');
  const bot = /^https:\/\/t\.me\/([A-Za-z0-9_]{5,32})\?/.exec(botUrl)?.[1];
  if (!bot) throw new Error('Invalid bot entry');
  return `https://t.me/${bot}?startapp=task_${boardId}_${taskId}`;
}
