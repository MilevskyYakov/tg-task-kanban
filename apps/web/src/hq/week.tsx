import type { HqOverview, HqWeekResult } from './contract';

function ResultRow({ result }: { result: HqWeekResult }) {
  const total = result.done + result.open;
  return <li className="hq-week-row">
    <div className="hq-week-top">
      <span className="hq-week-name">{result.title}</span>
      {total > 0 && <span className="hq-week-count" title="Закрыто карточек за неделю / всего связанных">{result.done} из {total}</span>}
    </div>
    {result.goal && <p className="hq-week-goal" title={result.goal}>{result.goal}</p>}
  </li>;
}

export function WeekCard({ week }: { week: HqOverview['week'] }) {
  return <section className="hq-card hq-week-card" aria-label="Результаты недели">
    <div>
      <div className="hq-card-head">
        <h2 className="hq-card-title">Неделя</h2>
        {week && <span className="hq-micro-label">{week.results.length} {week.results.length === 1 ? 'результат' : week.results.length < 5 ? 'результата' : 'результатов'}</span>}
      </div>
      <p className="hq-card-subtitle">{week ? week.title : 'План недели ещё не записан'}</p>
    </div>
    {week && <ol className="hq-week-list">{week.results.map((result) => <ResultRow key={result.title} result={result}/>)}</ol>}
  </section>;
}
