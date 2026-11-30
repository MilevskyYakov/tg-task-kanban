import type { HqOverview } from './contract';
import { greetingFor, longDate } from './format';

export function TopBar({ overview }: { overview: HqOverview }) {
  return <div className="hq-topbar">
    <div className="hq-topbar-left"><span className="hq-brand-mark">HQ</span><span>Сегодня</span></div>
    <div className="hq-topbar-right">
      <span>{longDate(overview.today)}</span>
      {overview.monthGoal && <><span className="hq-topbar-sep">·</span><span className="hq-goal" title={overview.monthGoal}>Цель месяца: {overview.monthGoal}</span></>}
    </div>
  </div>;
}

export function Header({ overview, onOpen }: { overview: HqOverview; onOpen: (boardId: string, taskId: string) => void }) {
  const action = overview.primaryAction;
  const ritual = overview.ritual;
  return <header className="hq-hero-header">
    <div className="hq-greeting-block">
      {ritual && <p className="hq-ritual-pill">{ritual.kind === 'retro' ? 'Сегодня ретро недели' : 'Сегодня план недели'}</p>}
      <h1 className="hq-greeting">{greetingFor(new Date().getHours())}, {overview.greetingName}</h1>
      {overview.summary && <p className="hq-day-summary">{overview.summary}</p>}
    </div>
    {action && <button type="button" className="hq-btn hq-btn-primary" onClick={() => onOpen(action.boardId, action.taskId)}>
      <span>{action.label}</span><span className="hq-btn-arrow" aria-hidden="true">→</span>
    </button>}
  </header>;
}
