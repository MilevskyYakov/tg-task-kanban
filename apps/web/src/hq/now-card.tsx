import { useRef } from 'react';
import type { HqTask } from './contract';
import type { OpenTask, RunAction } from './actions';
import { dueLabel, relativeDate, ddmm } from './format';
import { Ring } from './ring';

function Subtasks({ task, today }: { task: HqTask; today: string }) {
  const subs = task.subtasks;
  if (!subs || subs.remaining.length === 0) return <div className="hq-subtasks-col"><span className="hq-micro-label">Подзадач нет</span></div>;
  return <div className="hq-subtasks-col">
    <span className="hq-micro-label">Осталось подзадач · {subs.remaining.length} из {subs.total}</span>
    <ul className="hq-subtask-list">
      {subs.remaining.map((sub) => {
        const rel = sub.deadline ? relativeDate(sub.deadline, today) : null;
        const tone = rel?.tone === 'danger' ? ' hq-is-today' : rel?.tone === 'warn' ? ' hq-is-soon' : '';
        return <li className="hq-subtask-item" key={sub.id}>
          <span className={`hq-subtask-dot${tone}`} aria-hidden="true"/>
          <div className="hq-subtask-text">
            {rel && <span className={`hq-subtask-date${tone}`}>{rel.text}</span>}{rel && ' — '}{sub.title}
            {sub.reschedules > 0 && <span className="hq-subtask-note">перенесено {sub.reschedules} {sub.reschedules % 10 >= 2 && sub.reschedules % 10 <= 4 && (sub.reschedules % 100 < 12 || sub.reschedules % 100 > 14) ? 'раза' : 'раз'}</span>}
          </div>
        </li>;
      })}
    </ul>
  </div>;
}

export function NowCard({ task, today, onAction, onOpen }: { task: HqTask; today: string; onAction: RunAction; onOpen: OpenTask }) {
  const dateInput = useRef<HTMLInputElement>(null);
  const due = dueLabel(task.deadline, task.overdueDays, today);
  const subs = task.subtasks;
  const started = task.status === 'in_progress';
  const dueText = due.text.charAt(0).toUpperCase() + due.text.slice(1);
  const pillTone = task.reschedules >= 2 ? 'hq-is-danger' : 'hq-is-mono';
  const openPicker = () => {
    const input = dateInput.current;
    if (!input) return;
    if (typeof input.showPicker === 'function') input.showPicker(); else input.click();
  };
  return <article className="hq-now-card" aria-label="Задача сейчас">
    <div className="hq-now-head">
      <div className="hq-now-title-group">
        <Ring done={subs?.done ?? 0} total={subs?.total ?? 0} size="lg"/>
        <div>
          <div className="hq-now-meta">
            <span className="hq-now-kicker">Сейчас</span>
            {task.directionName && <span className="hq-now-dir">{task.directionName}</span>}
            {task.issueUrl && <span className="hq-now-ref">GitHub #{task.issueUrl.split('/').pop()}</span>}
          </div>
          <h2 className="hq-now-title">{task.title}</h2>
        </div>
      </div>
      <div className="hq-now-deadline">
        {task.reschedules > 0 && <span className={`hq-status-pill ${pillTone}`}>ПЕРЕНЕСЕНО {task.reschedules}×</span>}
        <span className={`hq-due-text${due.tone === 'danger' ? ' hq-is-danger' : ''}`}>{dueText}</span>
      </div>
    </div>
    <div className="hq-now-body">
      <Subtasks task={task} today={today}/>
      {task.reasons.length > 0 && <div className="hq-why-box">
        <div className="hq-why-head">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.2 14.3 13.2a.7.7 0 0 1-.6 1.05H2.3a.7.7 0 0 1-.6-1.05L8 2.2Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"/><path d="M8 6.2v3.3" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round"/><circle cx="8" cy="11.7" r=".75" fill="currentColor"/></svg>
          <span>Почему сейчас</span>
        </div>
        <p className="hq-why-text">{task.reasons.map((reason, i) => i === 0 ? reason.charAt(0).toUpperCase() + reason.slice(1) : reason).map((reason) => reason.replace(/\.$/, '')).join(', ')}.</p>
      </div>}
    </div>
    <div className="hq-now-footer">
      <div className="hq-now-actions">
        <button type="button" className="hq-btn hq-btn-primary" onClick={() => onAction(task, 'done')}>
          <span aria-hidden="true">✓</span><span>Готово</span>
        </button>
        {!started && <button type="button" className="hq-btn hq-btn-secondary" onClick={() => onAction(task, 'start')}>Взять в работу</button>}
        <span className="hq-resched">
          <button type="button" className="hq-btn hq-btn-secondary" onClick={openPicker}>Перенести срок</button>
          <input ref={dateInput} className="hq-date-input" type="date" tabIndex={-1} aria-label="Новая дата" defaultValue={task.deadline ?? today}
            onChange={(event) => { if (event.target.value) onAction(task, 'reschedule', event.target.value); }}/>
        </span>
        <button type="button" className="hq-btn hq-btn-secondary" onClick={() => onOpen(task.boardId, task.id)}>
          <span>Открыть</span><span className="hq-btn-arrow" aria-hidden="true">↗</span>
        </button>
      </div>
      <span className="hq-now-footnote">{subs ? `${subs.done} из ${subs.total} готово` : task.deadline ? `срок ${ddmm(task.deadline)}` : ''}{task.inProgressSince && started ? ` · в работе ${Math.max(1, Math.round((Date.now() - new Date(task.inProgressSince).getTime()) / 86_400_000))} дн.` : ''}</span>
    </div>
  </article>;
}
