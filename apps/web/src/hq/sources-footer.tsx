import type { HqOverview } from './contract';
import { countLabel, ddmm, relativeTime } from './format';

export function SourcesFooter({ sources, now }: { sources: HqOverview['sources']; now: number }) {
  const vault = sources.vault.ok && sources.vault.snapshotAt ? `Vault от ${ddmm(sources.vault.snapshotAt.slice(0, 10))}` : 'Vault недоступен';
  return <footer className="hq-sources-footer">
    <div className="hq-sources-status">
      <span className="hq-live-dot" aria-hidden="true"/>
      <span>Таска · {countLabel(sources.taska.boards, 'доска', 'доски', 'досок')} · обновлено {relativeTime(sources.taska.fetchedAt, now)} · {vault}</span>
    </div>
  </footer>;
}
