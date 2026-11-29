export function UnavailableState({ browser = false, rejected = false }: { browser?: boolean; rejected?: boolean }) {
  const text = rejected ? 'Ссылка для входа устарела или уже использована. Напишите боту /hq, чтобы получить новую.'
    : browser ? 'Чтобы открыть раздел в браузере, напишите боту /hq и откройте присланную ссылку.'
    : 'Этот раздел не существует или у вас нет к нему доступа.';
  return <div className="hq-state" role="status"><h1>Раздел недоступен</h1><p>{text}</p></div>;
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return <div className="hq-state" role="alert">
    <h1>Не удалось загрузить</h1>
    <p>Проверьте соединение и попробуйте ещё раз.</p>
    <button type="button" className="hq-btn hq-btn-secondary" onClick={onRetry}>Повторить</button>
  </div>;
}

const block = (className: string, height: number) => <div className={`hq-skel ${className}`} style={{ height }}/>;

/** Mirrors the real layout: header, pace band, two columns. */
export function HqSkeleton() {
  return <div className="hq-shell" role="status" aria-label="Загрузка" aria-busy="true">
    <div className="hq-hero-header"><div className="hq-greeting-block" style={{ flex: 1 }}>{block('hq-skel-line', 30)}<div style={{ height: 10 }}/>{block('hq-skel-line', 16)}</div></div>
    {block('hq-skel-card', 150)}
    <div className="hq-main-grid">
      <div className="hq-skel-stack">{block('hq-skel-card', 300)}{block('hq-skel-card', 260)}</div>
      <div className="hq-skel-stack">{block('hq-skel-card', 340)}{block('hq-skel-card', 180)}</div>
    </div>
  </div>;
}
