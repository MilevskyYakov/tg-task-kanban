import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { HqOverview, HqTask } from './contract';
import { menuItems, type OpenTask, type RunAction } from './actions';
import { ddmm, dueLabel } from './format';

type TabKey = 'today' | 'inProgress' | 'next' | 'waiting';
const TABS: { key: TabKey; label: string }[] = [
  { key: 'today', label: 'Сегодня и просрочено' },
  { key: 'inProgress', label: 'В работе' },
  { key: 'next', label: 'Дальше' },
  { key: 'waiting', label: 'Жду ответа' }
];

function waitingDue(task: HqTask, today: string): { text: string; danger: boolean } {
  if (!task.waitCheckAt) return { text: 'без даты проверки', danger: false };
  if (task.waitCheckAt < today) return { text: `проверить с ${ddmm(task.waitCheckAt)}`, danger: true };
  if (task.waitCheckAt === today) return { text: 'проверить сегодня', danger: true };
  return { text: `проверить ${ddmm(task.waitCheckAt)}`, danger: false };
}

function rowMeta(task: HqTask, tab: TabKey, today: string): { pill: { text: string; className: string } | null; due: { text: string; danger: boolean } } {
  const due = dueLabel(task.deadline, task.overdueDays, today);
  const stalled = task.state === 'stalled';
  const pill = stalled ? { text: 'зависло', className: 'hq-is-danger' }
    : task.state === 'in_progress' ? { text: 'в работе', className: 'hq-is-mono' }
    : task.state === 'waiting' ? { text: 'жду', className: 'hq-is-mono' }
    : { text: 'в плане', className: 'hq-is-mono' };
  if (tab === 'next' && task.reasons[0]) return { pill: null, due: { text: task.reasons[0], danger: due.tone === 'danger' } };
  if (tab === 'waiting' || (task.status === 'waiting' && !task.deadline)) return { pill: tab === 'waiting' ? null : pill, due: waitingDue(task, today) };
  if (task.deadline) return { pill, due: { text: due.text, danger: due.tone === 'danger' } };
  if (stalled) return { pill, due: { text: task.daysWithoutMovement > 0 ? `${task.daysWithoutMovement} дн. без хода` : 'без срока', danger: false } };
  if (task.inProgressSince) return { pill, due: { text: `в работе с ${ddmm(task.inProgressSince.slice(0, 10))}`, danger: false } };
  return { pill, due: { text: 'без срока', danger: false } };
}

function RowMenu({ task, onAction, onOpen, onClose }: { task: HqTask; onAction: RunAction; onOpen: OpenTask; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    const away = (event: MouseEvent) => { if (!ref.current?.parentElement?.contains(event.target as Node)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', escape); };
  }, [onClose]);
  const choose = (key: string) => {
    if (key === 'open') { onOpen(task.boardId, task.id); onClose(); return; }
    if (key === 'reschedule') { setPicking(true); return; }
    onAction(task, key as Parameters<RunAction>[1]);
    onClose();
  };
  return <div className="hq-menu" role="menu" ref={ref}>
    {picking
      ? <label className="hq-menu-date">Новая дата<input className="hq-date-input" type="date" autoFocus defaultValue={task.deadline ?? ''}
          onChange={(event) => { if (event.target.value) { onAction(task, 'reschedule', event.target.value); onClose(); } }}/></label>
      : menuItems(task).map((item) => <button type="button" role="menuitem" key={item.key} onClick={() => choose(item.key)}>{item.label}</button>)}
  </div>;
}

function Row({ task, tab, today, open, onToggle, onClose, ...menu }: { task: HqTask; tab: TabKey; today: string; open: boolean; onToggle: () => void; onClose: () => void; onAction: RunAction; onOpen: OpenTask }) {
  const meta = rowMeta(task, tab, today);
  const subtasks = task.subtasks ? ` · подзадачи ${task.subtasks.done}/${task.subtasks.total}` : '';
  return <div className="hq-row-wrap">
    <button type="button" className={`hq-check${task.state === 'stalled' ? ' hq-is-stuck' : ''}`} aria-label={`Готово: ${task.title}`} title="Отметить готовой"
      onClick={() => menu.onAction(task, 'done')}><span aria-hidden="true">✓</span></button>
    <button type="button" className="hq-task-row" aria-haspopup="menu" aria-expanded={open} onClick={onToggle} title="Действия с задачей">
      <span className="hq-task-info">
        <span className="hq-task-name">{task.title}</span>
        {tab === 'waiting' && task.waitReason
          ? <span className="hq-task-dir" title={task.waitReason}>{task.waitReason}</span>
          : (task.directionName || subtasks) && <span className="hq-task-dir">{task.directionName ?? ''}{subtasks}</span>}
      </span>
      <span className="hq-task-end">
        {meta.pill && <span className={`hq-status-pill ${meta.pill.className}`}>{meta.pill.text}</span>}
        <span className={`hq-task-due${meta.due.danger ? ' hq-is-danger' : ''}`}>{meta.due.text}</span>
        <span className="hq-row-more" aria-hidden="true">⋯</span>
      </span>
    </button>
    {open && <RowMenu task={task} onClose={onClose} {...menu}/>}
  </div>;
}

export function TaskList({ overview, onAction, onOpen, children }: { overview: HqOverview; onAction: RunAction; onOpen: OpenTask; children?: ReactNode }) {
  const [tab, setTab] = useState<TabKey>('today');
  const [openId, setOpenId] = useState<string | null>(null);
  const lists = overview.lists;
  const rows = lists[tab].filter((task) => task.id !== overview.now?.id);
  return <>
    <div className="hq-panel-toolbar">
      <div className="hq-tabs" role="tablist" aria-label="Фильтр задач">
        {TABS.map(({ key, label }) => <button type="button" role="tab" key={key} aria-selected={tab === key} className={`hq-tab${tab === key ? ' hq-is-active' : ''}`} onClick={() => { setTab(key); setOpenId(null); }}>
          {label} <span className="hq-tab-count">{lists[key].length}</span>
        </button>)}
      </div>
    </div>
    {children}
    <div className="hq-quiet-list" aria-label="Остальные задачи">
      {rows.length === 0 && <p className="hq-empty-list">Здесь пусто</p>}
      {rows.length > 0 && <p className="hq-list-hint">Кружок — готово. Нажми на задачу — взять в работу, перенести, открыть.</p>}
      {rows.map((task) => <Row key={task.id} task={task} tab={tab} today={overview.today} open={openId === task.id}
        onToggle={() => setOpenId((current) => current === task.id ? null : task.id)} onClose={() => setOpenId(null)} onAction={onAction} onOpen={onOpen}/>)}
    </div>
  </>;
}
