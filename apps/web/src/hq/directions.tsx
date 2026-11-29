import type { HqDirection, HqOverview } from './contract';
import { countLabel } from './format';
import { stateClass, stateTitle } from './state';

const signalClass = (kind: HqDirection['signal']['kind']): string =>
  kind === 'stalled' ? ' hq-is-danger' : kind === 'due' || kind === 'waiting' ? ' hq-is-warn' : '';

function DirectionRow({ direction }: { direction: HqDirection }) {
  return <div className="hq-dir-row">
    <div className="hq-dir-top">
      <span className="hq-dir-name" title={direction.name}>{direction.name}</span>
      <span className={`hq-dir-signal${signalClass(direction.signal.kind)}`}>{direction.signal.text}</span>
    </div>
    <div className="hq-dir-squares">{direction.cells.map((cell) => <span key={`${cell.boardId}:${cell.taskId}`} className={`hq-sq hq-${stateClass(cell.state)}`} title={stateTitle[cell.state]}/>)}</div>
  </div>;
}

export function Directions({ directions }: { directions: HqOverview['directions'] }) {
  const active = directions.filter((direction) => direction.status === 'active');
  const filled = active.filter((direction) => direction.cells.length > 0);
  const empty = active.filter((direction) => direction.cells.length === 0);
  const names = (status: HqDirection['status']) => directions.filter((direction) => direction.status === status).map((direction) => direction.name).join(', ');
  const parked = [['На паузе', names('paused')], ['Будущее', names('future')]].filter(([, list]) => list).map(([label, list]) => `${label}: ${list}`).join(' · ');
  return <section className="hq-card hq-matrix-card" aria-label="Направления">
    <div>
      <div className="hq-card-head">
        <h2 className="hq-card-title">Направления</h2>
        <span className="hq-micro-label">{countLabel(active.length, 'сфера', 'сферы', 'сфер')}</span>
      </div>
      <p className="hq-card-subtitle">1 квадрат = 1 карточка, цвет — состояние</p>
    </div>
    <div className="hq-matrix-list">{filled.map((direction) => <DirectionRow key={direction.id} direction={direction}/>)}</div>
    {(empty.length > 0 || parked) && <div className="hq-empty-dirs">
      {empty.length > 0 && <p>Без задач: {empty.map((direction) => direction.name).join(', ')}</p>}
      {parked && <p>{parked}</p>}
    </div>}
  </section>;
}
