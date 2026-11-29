import { api, json } from '../api';
import type { HqActionRequest, HqActionResponse, HqOverview } from './contract';

export class HqHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function hqRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...init });
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = await response.json() as { error?: string };
      if (body.error) message = body.error;
    } catch { /* non-JSON error body */ }
    throw new HqHttpError(response.status, message);
  }
  return response.json() as Promise<T>;
}

let session: Promise<void> | undefined;

/** Reuses the app's Telegram initData -> session cookie bootstrap. Outside Telegram an existing cookie is used as is. */
export function ensureSession(): Promise<void> {
  const initData = window.Telegram?.WebApp?.initData;
  if (!initData) return Promise.resolve();
  session ??= api('/api/auth/telegram', json('POST', { initData })).then(() => undefined, (error: unknown) => {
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
