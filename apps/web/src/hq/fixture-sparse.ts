import type { HqDirection, HqOverview } from './contract';
import { createFixtureOverview } from './fixture';

// Sparse real-world shape: raw project names as directions, many empty ones, no subtasks, no changes, long goal.
const LONG = ['Найм — удалённая работа', 'Сайт (SEO/GEO)', 'Заказы kAIros: консалтинг и воркшопы для малого бизнеса'];
const EMPTY = ['Здоровье', 'Финансы', 'Семья', 'Обучение', 'Дом', 'Путешествия', 'Спорт', 'Чтение', 'Музыка', 'Фото', 'Хобби', 'Подкаст', 'Налоги', 'Авто'];

export function createSparseOverview(): HqOverview {
  const base = createFixtureOverview();
  const filled: HqDirection[] = base.directions.slice(0, 3).map((direction, i) => ({ ...direction, name: LONG[i] }));
  const empty: HqDirection[] = EMPTY.map((name) => ({ id: `project:${name}`, name, status: 'active', currentPage: null, nextStep: null, cells: [], signal: { kind: 'empty', text: 'нет задач' }, daysWithoutMovement: null }));
  return {
    ...base,
    monthGoal: 'Выйти на стабильный доход от заказов kAIros и закрыть найм до конца декабря, не потеряв темп по Мементо',
    now: base.now ? { ...base.now, subtasks: null } : null,
    directions: [...filled, ...empty, ...base.directions.filter((direction) => direction.status !== 'active')],
    changes: []
  };
}
