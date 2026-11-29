import type { HqOverview, HqTaskState } from './contract';
import { countLabel } from './format';
import { stateClass, stateTitle } from './state';

type Strip = HqOverview['pace']['strip'];
const GROUPS: { key: string; states: HqTaskState[] }[] = [
  { key: 'done', states: ['done'] },
  { key: 'active', states: ['in_progress'] },
  { key: 'stuck', states: ['stalled'] },
  { key: 'plan', states: ['planned', 'waiting'] }
];

function Barcode({ strip }: { strip: Strip }) {
  const groups = GROUPS.map((group) => ({ ...group, items: strip.filter((item) => group.states.includes(item.state)) })).filter((group) => group.items.length > 0);
  return <div className="hq-barcode" role="img" aria-label={`Штрихкод ${strip.length} моих карточек`}>
    {groups.map((group) => <div className="hq-bar-group" style={{ ['--count' as string]: group.items.length }} key={group.key}>
      {group.items.map((item) => <span key={item.taskId} className={`hq-bar hq-${stateClass(item.state)}`} title={stateTitle[item.state]}/>)}
    </div>)}
  </div>;
}

export function PaceBand({ pace }: { pace: HqOverview['pace'] }) {
  const delta = pace.doneThisWeek - pace.doneLastWeek;
  const count = (state: HqTaskState) => pace.strip.filter((item) => item.state === state).length;
  const planned = count('planned') + count('waiting');
  return <section className="hq-card hq-tempo-card" aria-label="Темп и распределение задач">
    <div className="hq-tempo-lead">
      <span className="hq-micro-label">Закрыто за неделю</span>
      <div className="hq-tempo-big-row">
        <span className="hq-tempo-big">{pace.doneThisWeek}</span>
        <span className="hq-tempo-unit">{countLabel(pace.doneThisWeek, 'задача', 'задачи', 'задач').replace(/^\d+ /, '')}</span>
      </div>
      <div className="hq-tempo-delta">
        <span className="hq-delta-pill" style={delta < 0 ? { background: 'var(--surface-subtle)', color: 'var(--text-secondary)' } : undefined}>{delta > 0 ? `+${delta}` : delta}</span>
        <span>к прошлой неделе</span>
      </div>
    </div>
    <div className="hq-tempo-body">
      <div className="hq-kpi-row">
        <div className="hq-kpi-item">
          <span className="hq-micro-label">В работе</span>
          <div className="hq-kpi-val"><span>{pace.inProgress}</span><span className="hq-kpi-sub">/ лимит {pace.inProgressLimit}</span></div>
          {pace.stalled > 0 && <span className="hq-kpi-flag">в т.ч. {pace.stalled} зависло</span>}
        </div>
        <div className="hq-kpi-item"><span className="hq-micro-label">Жду</span><div className="hq-kpi-val">{pace.waiting}</div></div>
        <div className="hq-kpi-item"><span className="hq-micro-label">Просрочено</span><div className={`hq-kpi-val${pace.overdue > 0 ? ' hq-is-danger' : ''}`}>{pace.overdue}</div></div>
        <div className="hq-kpi-item"><span className="hq-micro-label">Ничьи</span><div className="hq-kpi-val hq-is-muted">{pace.unowned}</div></div>
      </div>
      <div className="hq-barcode-wrap">
        <Barcode strip={pace.strip}/>
        <div className="hq-barcode-meta">
          <div className="hq-legend">
            <span className="hq-legend-item"><span className="hq-legend-tick hq-done"/>Готово за неделю {count('done')}</span>
            <span className="hq-legend-item"><span className="hq-legend-tick hq-active"/><span className="hq-legend-tick hq-stuck"/>В работе {pace.inProgress}{pace.stalled > 0 && <>, из них зависло {pace.stalled}</>}</span>
            <span className="hq-legend-item"><span className="hq-legend-tick hq-plan"/>В плане {planned}</span>
          </div>
          <span>1 черта = 1 моя карточка · всего {pace.strip.length}</span>
        </div>
      </div>
    </div>
  </section>;
}
