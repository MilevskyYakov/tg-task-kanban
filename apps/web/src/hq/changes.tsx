import type { HqChange, HqOverview } from './contract';
import { changeTime } from './format';

const BADGE: Record<HqChange['kind'], { glyph: string; className: string }> = {
  done: { glyph: '✓', className: ' hq-is-ok' },
  assigned: { glyph: '+', className: '' },
  created: { glyph: '+', className: '' },
  rescheduled: { glyph: '!', className: ' hq-is-warn' },
  status: { glyph: '↻', className: '' }
};

function splitLead(text: string): [string, string] {
  const index = text.indexOf(':');
  return index > 0 && index < 40 ? [text.slice(0, index + 1), text.slice(index + 1)] : ['', text];
}

export function Changes({ changes, today }: { changes: HqOverview['changes']; today: string }) {
  return <section className="hq-card hq-changes-card" aria-label="Изменилось со вчера">
    <div className="hq-changes-head"><span className="hq-changes-dot" aria-hidden="true"/><h2 className="hq-micro-label">Изменилось со вчера</h2></div>
    {changes.length === 0
      ? <p className="hq-card-subtitle">Со вчера без изменений</p>
      : <div className="hq-change-list">{changes.map((change) => {
        const badge = BADGE[change.kind];
        const [lead, rest] = splitLead(change.text);
        return <div className="hq-change-item" key={`${change.taskId}:${change.at}:${change.kind}`}>
          <span className={`hq-change-badge${badge.className}`} aria-hidden="true">{badge.glyph}</span>
          <div>
            <p className="hq-change-text">{lead && <strong>{lead}</strong>}{rest}</p>
            <p className="hq-change-meta">{change.directionName ? `${change.directionName} · ` : ''}{changeTime(change.at, today)}</p>
          </div>
        </div>;
      })}</div>}
  </section>;
}
