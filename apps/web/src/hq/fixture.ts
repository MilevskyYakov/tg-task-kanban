import type { HqChange, HqDirection, HqOverview, HqTask, HqTaskState, HqTaskStatus } from './contract';

// Realistic demo data for reviewing /hq without the API (dev builds only: /hq?fixture=1).
const TODAY = '2026-11-30';
const BOARD = 'b0000000-0000-4000-8000-000000000001';

type Spec = { title: string; dir: string; state: HqTaskState; deadline?: string; overdue?: number; idle?: number; resched?: number; subs?: [number, number]; reasons?: string[] };

const PARKED: [string, 'paused' | 'future'][] = [['Мнема', 'paused'], ['Доги', 'future'], ['Приложение для собак', 'future']];
const DIRECTIONS = ['Найм', 'Заказы kAIros', 'Мементо', 'Бобы', 'Писарь', 'Здоровье', 'Личное развитие'];

const NOW_TITLE = 'Продолжить поиск работы: компании напрямую, сообщества и адресные отклики';

const specs: Spec[] = [
  { title: 'Обновить резюме и портфолио', dir: 'Найм', state: 'done' },
  { title: 'Отправить смету клиенту', dir: 'Заказы kAIros', state: 'done' },
  { title: 'Созвон по AI-воркшопу', dir: 'Заказы kAIros', state: 'done' },
  { title: 'Ревью схемы авторизации', dir: 'Мементо', state: 'done' },
  { title: NOW_TITLE, dir: 'Найм', state: 'in_progress', deadline: TODAY, resched: 3, idle: 1, subs: [3, 5], reasons: ['срок сегодня', 'перенесено 3 раза', 'в работе 12 дн'] },
  { title: 'Подготовить короткий питч-кейс', dir: 'Найм', state: 'planned', deadline: '2026-12-01', reasons: ['срок завтра'] },
  { title: 'Обновить список 15 целевых компаний', dir: 'Найм', state: 'planned' },
  { title: 'Проверить ответы по откликам', dir: 'Найм', state: 'planned' },
  { title: 'Черновик сопроводительного письма', dir: 'Найм', state: 'planned' },
  { title: 'Проверить пробелы в партнёрских договорённостях kAIros', dir: 'Заказы kAIros', state: 'planned' },
  { title: 'Описать пакет AI-аудита', dir: 'Заказы kAIros', state: 'planned' },
  { title: 'Обновить кейс для сайта', dir: 'Заказы kAIros', state: 'planned' },
  { title: 'Сверить дебиторку за ноябрь', dir: 'Заказы kAIros', state: 'planned', deadline: '2026-12-02', reasons: ['срок 02.12'] },
  { title: 'Согласовать макет онбординга', dir: 'Мементо', state: 'planned', reasons: ['важно и срочно'] },
  { title: 'Проверить логи миграции', dir: 'Мементо', state: 'planned' },
  { title: 'Обновить чек-лист релиза', dir: 'Мементо', state: 'planned' },
  { title: 'Сверить план закупки на декабрь', dir: 'Бобы', state: 'planned' },
  { title: 'Проверить остатки по складу', dir: 'Бобы', state: 'planned' },
  { title: 'Набросать структуру следующего поста', dir: 'Писарь', state: 'planned' },
  { title: 'Собрать заметки за месяц', dir: 'Писарь', state: 'planned' },
  { title: 'Подвести итоги 2026 по YearCompass', dir: 'Личное развитие', state: 'planned', deadline: '2026-12-20', subs: [1, 4] },
  { title: 'Разобрать сохранённые статьи', dir: 'Личное развитие', state: 'planned' },
  { title: 'Наметить план чтения на зиму', dir: 'Личное развитие', state: 'planned' },
  { title: 'Уточнить условия AI-мастерских', dir: 'Заказы kAIros', state: 'stalled', deadline: '2026-11-28', overdue: 2, idle: 9, resched: 2, subs: [1, 3], reasons: ['просрочено 2 дн.', 'перенесено 2 раза'] },
  { title: 'Шаблон коммерческого предложения', dir: 'Заказы kAIros', state: 'stalled', idle: 8 },
  { title: 'Финализировать ТЗ на аналитику', dir: 'Мементо', state: 'stalled', idle: 7 },
  { title: 'Выгрузка остатков', dir: 'Бобы', state: 'stalled', idle: 11 },
  { title: 'Соционика: тип личности в систему', dir: 'Личное развитие', state: 'stalled', idle: 104 },
  { title: 'Изучить Sequoia AI Ascent 2025', dir: 'Личное развитие', state: 'stalled', idle: 47 }
];

const waitingSpecs: Spec[] = [
  { title: 'Ответ по выгрузке остатков', dir: 'Бобы', state: 'waiting', idle: 11 },
  { title: 'Согласование договора с партнёром', dir: 'Заказы kAIros', state: 'waiting', idle: 4 },
  { title: 'Доступ к тестовому стенду', dir: 'Мементо', state: 'waiting', idle: 2 }
];

const statusOf = (state: HqTaskState): HqTaskStatus =>
  state === 'done' ? 'done' : state === 'waiting' ? 'waiting' : state === 'planned' ? 'todo' : 'in_progress';

const SUBTASK_POOL: { title: string; deadline: string; reschedules: number }[] = [
  { title: 'Отправить 5 адресных откликов напрямую в компании', deadline: TODAY, reschedules: 3 },
  { title: 'Опубликовать короткий питч в 2 профильных сообществах', deadline: '2026-12-01', reschedules: 0 }
];

function build(spec: Spec, index: number, layer: 'mine' | 'waiting'): HqTask {
  const [done, total] = spec.subs ?? [0, 0];
  const isNow = spec.title === NOW_TITLE;
  return {
    id: `t${layer === 'mine' ? '' : 'w'}${index}`, boardId: BOARD, boardName: 'Личные задачи', title: spec.title,
    status: statusOf(spec.state), layer, state: spec.state,
    directionId: `dir:${spec.dir}`, directionName: spec.dir, projectName: spec.dir,
    assigneeName: layer === 'mine' ? 'Яков' : 'Воскобойников',
    deadline: spec.deadline ?? null, overdueDays: spec.overdue ?? 0, reschedules: spec.resched ?? 0,
    daysWithoutMovement: spec.idle ?? 0, inProgressSince: spec.state === 'in_progress' || spec.state === 'stalled' ? '2026-11-18T09:00:00.000Z' : null,
    issueUrl: isNow ? 'https://github.com/example/repo/issues/651' : null, parentId: null,
    subtasks: total > 0 ? {
      done, total,
      remaining: isNow
        ? SUBTASK_POOL.map((item, i) => ({ id: `s${i}`, boardId: BOARD, title: item.title, deadline: item.deadline, reschedules: item.reschedules, done: false }))
        : Array.from({ length: total - done }, (_, i) => ({ id: `s${index}-${i}`, boardId: BOARD, title: `Шаг ${done + i + 1}`, deadline: null, reschedules: 0, done: false }))
    } : null,
    recurring: false, waitReason: spec.state === 'waiting' ? spec.title : null, waitCheckAt: spec.state === 'waiting' ? TODAY : null,
    version: `v${index}`, reasons: spec.reasons ?? []
  };
}

function directionOf(name: string, tasks: HqTask[], signal: HqDirection['signal'], idle: number | null): HqDirection {
  return {
    id: `dir:${name}`, name, status: 'active', currentPage: null, nextStep: null, signal, daysWithoutMovement: idle,
    cells: tasks.filter((task) => task.directionName === name).map(({ id, boardId, state }) => ({ taskId: id, boardId, state }))
  };
}

export function createFixtureOverview(): HqOverview {
  const mine = specs.map((spec, i) => build(spec, i, 'mine'));
  const waiting = waitingSpecs.map((spec, i) => build(spec, i, 'waiting'));
  const all = [...mine, ...waiting];
  const now = mine.find((task) => task.title === NOW_TITLE) ?? null;
  const open = mine.filter((task) => task.state !== 'done');
  const generatedAt = new Date(Date.now() - 2 * 60_000).toISOString();
  const signals: Record<string, [HqDirection['signal'], number | null]> = {
    'Найм': [{ kind: 'due', text: 'срок сегодня' }, 0],
    'Заказы kAIros': [{ kind: 'stalled', text: '2 зависло' }, 2],
    'Мементо': [{ kind: 'stalled', text: '1 зависло' }, 1],
    'Бобы': [{ kind: 'waiting', text: 'ждём 11 дн.' }, 11],
    'Писарь': [{ kind: 'quiet', text: 'тишина 9 дн.' }, 9],
    'Здоровье': [{ kind: 'empty', text: 'нет задач' }, null],
    'Личное развитие': [{ kind: 'stalled', text: '2 зависло' }, 47]
  };
  const changes: HqChange[] = [
    { at: new Date(Date.now() - 20 * 3_600_000).toISOString(), kind: 'done', text: 'Владислав закрыл: Проверить деплой тестового стенда', actorName: 'Владислав', taskId: 'x1', boardId: BOARD, directionName: 'Мементо' },
    { at: new Date(Date.now() - 4 * 3_600_000).toISOString(), kind: 'assigned', text: 'Новое на тебе: Согласовать макет онбординга', actorName: 'Владислав', taskId: 't13', boardId: BOARD, directionName: 'Мементо' },
    { at: new Date(Date.now() - 9 * 3_600_000).toISOString(), kind: 'rescheduled', text: 'Срок перенесён: Выгрузка остатков 28.11 → 30.11', actorName: 'Воскобойников', taskId: 't26', boardId: BOARD, directionName: 'Бобы' }
  ];
  return {
    generatedAt, today: TODAY, timezone: 'Asia/Ho_Chi_Minh', greetingName: 'Яков',
    summary: 'Сегодня 2 дела. Найм: отклик до завтра. 6 задач висят в работе больше недели.',
    monthGoal: '+60 000 ₽ к 02.12',
    primaryAction: now ? { label: 'Открыть: отклики Найм', taskId: now.id, boardId: now.boardId } : null,
    ritual: { kind: 'retro', title: 'Ретро недели', taskId: 'ritual', boardId: BOARD },
    week: { title: 'Неделя 49 · 30.11–06.12.2026', page: 'Дневник/2026/Ноябрь/Неделя 49/2026-W49.md', results: [
      { title: 'Заказы Кайроса', goal: 'по каждому живому лиду и тендеру сделан следующий шаг; каждый будний день — минимум 10 откликов на проекты и тендеры.', check: 'таблица «Ведение клиентов»', done: 3, open: 9 },
      { title: 'Найм', goal: '5 откликов каждый будний день; четыре живых отклика дожаты.', check: 'таблица «Вакансии»', done: 1, open: 5 },
      { title: 'Бобы', goal: 'каждый день пользовался Бобами сам, баги записаны, самые мешающие исправлены; выпущен ролик.', check: null, done: 0, open: 2 },
      { title: 'YouTube', goal: 'канал готов к первому ролику.', check: null, done: 0, open: 3 }
    ] },
    pace: {
      doneThisWeek: 4, doneLastWeek: 2, inProgress: 7, inProgressLimit: 4, stalled: 6, waiting: 3, overdue: 1, unowned: 14,
      strip: mine.map(({ id, boardId, state }) => ({ taskId: id, boardId, state }))
    },
    now,
    lists: {
      today: open.filter((task) => task.deadline !== null && task.deadline <= TODAY),
      inProgress: open.filter((task) => task.status === 'in_progress').sort((a, b) => Number(b.state === 'stalled') - Number(a.state === 'stalled')),
      waiting: waiting.map((task) => ({ ...task, layer: 'mine' as const })),
      next: mine.filter((task) => ['Подготовить короткий питч-кейс', 'Согласовать макет онбординга', 'Сверить дебиторку за ноябрь', 'Подвести итоги 2026 по YearCompass'].includes(task.title))
    },
    directions: [
      ...DIRECTIONS.map((name) => directionOf(name, all, signals[name][0], signals[name][1])),
      ...PARKED.map(([name, status]) => ({ ...directionOf(name, [], { kind: 'ok' as const, text: '' }, null), status }))
    ],
    changes,
    sources: { taska: { boards: 5, fetchedAt: generatedAt }, vault: { ok: true, snapshotAt: '2026-11-29T18:00:00.000Z', error: null } }
  };
}
