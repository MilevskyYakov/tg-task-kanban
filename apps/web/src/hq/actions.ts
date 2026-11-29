import type { HqActionName, HqTask } from './contract';

export type RunAction = (task: HqTask, action: HqActionName, date?: string) => void;
export type OpenTask = (boardId: string, taskId: string) => void;

export interface MenuItem { key: HqActionName | 'open'; label: string }

/** Row menu entries; the entry equal to the task's current status is hidden. */
export function menuItems(task: HqTask): MenuItem[] {
  const items: MenuItem[] = [];
  if (task.status !== 'in_progress') items.push({ key: 'start', label: 'Запустить' });
  if (task.status !== 'waiting') items.push({ key: 'defer', label: 'Отложить' });
  if (task.status !== 'todo') items.push({ key: 'plan', label: 'В план' });
  items.push({ key: 'reschedule', label: 'Перенести' }, { key: 'done', label: 'Готово' }, { key: 'open', label: 'Открыть в Таске' });
  return items;
}
