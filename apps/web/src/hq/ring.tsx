// Progress ring from subtasks. size "lg" = 40px (Сейчас), "sm" = 28px (list rows).
const GEOMETRY = {
  lg: { box: 40, radius: 16.5, stroke: 3, className: 'hq-ring-lg', valueClass: 'hq-ring-lg-val' },
  sm: { box: 28, radius: 11, stroke: 2.2, className: 'hq-ring-sm', valueClass: 'hq-ring-sm-val' }
} as const;

export function Ring({ done, total, size, tone = 'fill' }: { done: number; total: number; size: 'lg' | 'sm'; tone?: 'fill' | 'stuck' }) {
  const { box, radius, stroke, className, valueClass } = GEOMETRY[size];
  const center = box / 2;
  const circumference = 2 * Math.PI * radius;
  const hasProgress = total > 0;
  const offset = hasProgress ? circumference * (1 - Math.min(done, total) / total) : circumference;
  const label = hasProgress ? `Прогресс ${done} из ${total}` : 'Без подзадач';
  return <span className={className} role="img" aria-label={label}>
    <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true">
      <circle cx={center} cy={center} r={radius} fill="none" stroke="var(--ring-track)" strokeWidth={stroke}/>
      {hasProgress && done > 0 && <circle cx={center} cy={center} r={radius} fill="none" stroke={tone === 'stuck' ? 'var(--bar-stuck)' : 'var(--ring-fill)'} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset}/>}
    </svg>
    {hasProgress && <span className={valueClass}>{done}/{total}</span>}
  </span>;
}
