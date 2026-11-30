import type { HqActionName, HqTask } from './contract';

export type RunAction = (task: HqTask, action: HqActionName, date?: string) => void;
export type OpenTask = (boardId: string, taskId: string) => void;

export interface MenuItem { key: HqActionName | 'open'; label: string }

/** Row menu entries in plain words; the entry equal to the task's current status is hidden. */
export function menuItems(task: HqTask): MenuItem[] {
  const items: MenuItem[] = [{ key: 'done', label: '✓ Готово' }];
  if (task.status !== 'in_progress') items.push({ key: 'start', label: 'Взять в работу' });
  if (task.status !== 'waiting') items.push({ key: 'defer', label: 'Жду ответа' });
  if (task.status !== 'todo') items.push({ key: 'plan', label: 'Вернуть в план' });
  items.push({ key: 'reschedule', label: 'Перенести срок' }, { key: 'open', label: 'Открыть в Таске ↗' });
  return items;
}

/** Action that returns a just-closed task to the status it had before. */
export const undoAction = (status: HqTask['status']): HqActionName =>
  status === 'in_progress' ? 'start' : status === 'waiting' ? 'defer' : 'plan';
