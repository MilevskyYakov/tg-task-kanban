import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseMarkdown } from '../src/hq/frontmatter.js';
import { monthGoalFrom, readVault, sectionNextStep } from '../src/hq/vault.js';

const write = async (root: string, relative: string, content: string) => {
  await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
  await writeFile(path.join(root, relative), content);
};

test('frontmatter parser handles scalars, inline and dash lists, quotes and CRLF', () => {
  const { data, body } = parseMarkdown('---\r\nrole: current\r\ntaska: [Мементо, "Бобы, большие"]\r\nhq_name: \'Имя\'\r\nlist:\r\n  - a\r\n  - "b"\r\nempty:\r\n---\r\n# Тело\r\n');
  assert.equal(data.role, 'current');
  assert.deepEqual(data.taska, ['Мементо', 'Бобы, большие']);
  assert.equal(data.hq_name, 'Имя');
  assert.deepEqual(data.list, ['a', 'b']);
  assert.deepEqual(data.empty, []);
  assert.match(body, /^# Тело/);
  assert.deepEqual(parseMarkdown('# без frontmatter').data, {});
});

test('section helpers', () => {
  assert.equal(sectionNextStep('# A\n## Следующий шаг\n\n- [ ] Позвонить\n- второй\n## Другое'), 'Позвонить');
  assert.equal(sectionNextStep('## Ближайший шаг\n## Пусто'), null);
  assert.equal(sectionNextStep('# Нет'), null);
  assert.equal(monthGoalFrom('## План\n### Не это\n## Результат месяца\n\ntext\n### Запустить MVP\n### Второе'), 'Запустить MVP');
  assert.equal(monthGoalFrom('## Результат\n## Другое\n### Поздно'), null);
});

test('reads current directions, skips excluded folders, month goal and snapshot time', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hq-vault-'));
  try {
    await write(root, 'Бизнес/Мементо.md', '---\nrole: current\ntaska:\n  - Мементо\n  - Бобы\n---\n# Мементо проект\n\n## Следующий шаг\n- Сверстать лендинг\n');
    await write(root, 'Бизнес/Named.md', '---\nrole: current\ntaska: Один\nhq_name: Свой\nhq_next: Сделать X\n---\n# Игнор\n');
    await write(root, 'Бизнес/NoTaska.md', '---\nrole: current\n---\n# Без taska\n');
    await write(root, 'Бизнес/Other.md', '---\nrole: archive\ntaska: [Нет]\n---\n# Не current\n');
    await write(root, 'Бизнес/Plain.md', '# no frontmatter\n');
    await write(root, 'Файл-имя.md', '---\nrole: current\ntaska: [Z]\n---\nбез заголовка\n');
    for (const dir of ['.git', '.obsidian', '.trash', 'graphify-out', '_Система/Архив']) await write(root, `${dir}/X.md`, '---\nrole: current\ntaska: [Скрыто]\n---\n# Скрыто\n');
    await write(root, 'Дневник/2026/Ноябрь/2026-11.md', '# Ноябрь\n## Результат месяца\n### Закрыть MVP HQ\n');
    const result = await readVault(root, '2026-11-30');
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.directions.map((item) => item.name), ['Мементо проект', 'Свой', 'Файл-имя'].sort((a, b) => a.localeCompare(b, 'ru')));
    const memento = result.directions.find((item) => item.name === 'Мементо проект')!;
    assert.deepEqual({ id: memento.id, nextStep: memento.nextStep, projects: memento.projects }, { id: 'Бизнес/Мементо.md', nextStep: 'Сверстать лендинг', projects: ['Мементо', 'Бобы'] });
    const named = result.directions.find((item) => item.name === 'Свой')!;
    assert.equal(named.nextStep, 'Сделать X');
    assert.deepEqual(named.projects, ['Один']);
    assert.equal(result.monthGoal, 'Закрыть MVP HQ');
    assert.ok(result.snapshotAt && !Number.isNaN(Date.parse(result.snapshotAt)));
    assert.equal((await readVault(root, '2026-10-05')).ok && (await readVault(root, '2026-10-05') as { monthGoal: string | null }).monthGoal, null);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('vault failures never throw and return ok:false', async () => {
  const missing = await readVault(path.join(os.tmpdir(), 'hq-vault-does-not-exist-xyz'), '2026-11-30');
  assert.equal(missing.ok, false);
  assert.match(missing.ok ? '' : missing.error, /Vault/);
  const root = await mkdtemp(path.join(os.tmpdir(), 'hq-vault-file-'));
  try {
    await write(root, 'file.md', 'x');
    const notDir = await readVault(path.join(root, 'file.md'), '2026-11-30');
    assert.equal(notDir.ok, false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('frontmatter: quoted flow items keep spaces, parentheses, slashes and em dash; empty list is present', () => {
  const { data } = parseMarkdown('---\nrole: current\ntaska: ["Найм — удалённая работа"]\nother: [Кайрос, kAIros, "Сайт (SEO/GEO)", Тг-канал]\nnone: []\n---\n');
  assert.deepEqual(data.taska, ['Найм — удалённая работа']);
  assert.deepEqual(data.other, ['Кайрос', 'kAIros', 'Сайт (SEO/GEO)', 'Тг-канал']);
  assert.deepEqual(data.none, []);
  assert.equal(Object.hasOwn(data, 'none'), true);
});

test('vault: taska key presence makes a direction, statuses and paused/future lists are read', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hq-vault-'));
  try {
    await write(root, 'A.md', '---\nrole: current\ntaska: []\nhq_name: Здоровье\n---\n# x\n');
    await write(root, 'B.md', '---\nrole: current\ntaska: [Кайрос, "Сайт (SEO/GEO)"]\nhq_name: kAIros\nhq_paused: [Мнема]\nhq_future: [Доги, Приложение для собак]\n---\n');
    await write(root, 'C.md', '---\nrole: current\ntaska: [Х]\nhq_name: Пауза\nhq_status: пауза\n---\n');
    await write(root, 'D.md', '---\nrole: current\ntaska: [Y]\nhq_name: Будущее\nhq_status: будущее\n---\n');
    await write(root, 'E.md', '---\nrole: current\ntaska: [Z]\nhq_name: Скрыт\nhq_status: скрыто\n---\n');
    await write(root, 'F.md', '---\nrole: current\nhq_name: Без ключа\n---\n');
    const result = await readVault(root, '2026-11-30');
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const by = (name: string) => result.directions.find((item) => item.name === name)!;
    assert.equal(by('Без ключа'), undefined);
    assert.deepEqual(by('Здоровье').projects, []);
    assert.equal(by('Здоровье').status, 'active');
    assert.deepEqual(by('kAIros').projects, ['Кайрос', 'Сайт (SEO/GEO)']);
    assert.deepEqual(by('kAIros').pausedProjects, ['Мнема']);
    assert.deepEqual(by('kAIros').futureProjects, ['Доги', 'Приложение для собак']);
    assert.deepEqual(['Пауза', 'Будущее', 'Скрыт'].map((name) => by(name).status), ['paused', 'future', 'hidden']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('week plan: numbered results under «## План» with goal, check and quoted cards', async () => {
  const { parseWeekPlan } = await import('../src/hq/week.js');
  const body = '# Неделя 49 · 30.11–06.12\n\n## План\n\n### 1. Заказы Кайроса\n- **К воскресенью:** шаг по каждому лиду.\n- **Проверка:** таблица.\n- **Таска:** повтор «Заказы: отправить 10 откликов»; карточки «Заказ · …».\n\n### Мелочи\n- **Таска:** «Не считать»\n\n### 2. YouTube\n- **К воскресенью:** канал готов.\n\n## Ретро\n### 3. Не план\n';
  assert.deepEqual(parseWeekPlan(body, 'w.md'), { title: 'Неделя 49 · 30.11–06.12', page: 'w.md', results: [
    { title: 'Заказы Кайроса', goal: 'шаг по каждому лиду.', check: 'таблица.', cards: ['Заказы: отправить 10 откликов', 'Заказ · …'] },
    { title: 'YouTube', goal: 'канал готов.', check: null, cards: [] }
  ] });
  assert.equal(parseWeekPlan('# Неделя\n## Ретро\n', 'w.md'), null);
});

test('week file: ISO week of today under Дневник, reports in Штаб ignored', async () => {
  const { weekFileFor } = await import('../src/hq/vault.js');
  const files = ['Дневник/Штаб/Отчеты/2026-W49.md', 'Дневник/2026/Ноябрь/Неделя 49/2026-W49.md', 'Дневник/2026/Ноябрь/Неделя 48/2026-W48.md'];
  assert.equal(weekFileFor(files, '2026-12-01'), 'Дневник/2026/Ноябрь/Неделя 49/2026-W49.md');
  assert.equal(weekFileFor(files, '2026-12-06'), 'Дневник/2026/Ноябрь/Неделя 49/2026-W49.md');
  assert.equal(weekFileFor(files, '2026-12-07'), null);
  assert.equal(weekFileFor(['Дневник/2027/Январь/Неделя 53/2026-W53.md'], '2027-01-01'), 'Дневник/2027/Январь/Неделя 53/2026-W53.md');
});
