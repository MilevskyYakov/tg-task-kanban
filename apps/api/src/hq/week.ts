// Weekly plan: parse the Vault week file and count linked Taska cards (spec: "Неделя").
import type { HqWeek, HqWeekResult } from './contract.js';
import type { DTask, WeekPlan, WeekPlanResult } from './types.js';

const PLAN_HEADING = /^##\s+План(?:\s|$)/i;
const RESULT_HEADING = /^###\s+\d+[.)]\s+(.+?)\s*#*\s*$/;
const FIELD = /^\s*[-*+]\s+\*\*([^*]+?):?\*\*:?\s*(.*)$/;
const QUOTED = /«([^»]+)»/g;

const fieldKey = (label: string) => label.trim().toLowerCase().replace(/:$/, '');

/** Results are the numbered "### N. Title" headings under "## План"; other headings (мелочи, не делаем) are ignored. */
export function parseWeekPlan(body: string, page: string): WeekPlan | null {
  const lines = body.split('\n');
  const title = lines.map((line) => /^#\s+(.+?)\s*#*\s*$/.exec(line)?.[1]).find(Boolean) ?? page;
  const start = lines.findIndex((line) => PLAN_HEADING.test(line));
  if (start < 0) return null;
  const results: WeekPlanResult[] = [];
  let current: WeekPlanResult | null = null;
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const heading = RESULT_HEADING.exec(line);
    if (heading) { current = { title: heading[1].trim(), goal: null, check: null, cards: [] }; results.push(current); continue; }
    if (/^###\s/.test(line)) { current = null; continue; }
    const field = current && FIELD.exec(line);
    if (!current || !field) continue;
    const key = fieldKey(field[1]);
    const value = field[2].trim() || null;
    if (key === 'к воскресенью') current = { ...current, goal: value };
    else if (key === 'проверка') current = { ...current, check: value };
    else if (key === 'таска' && value) current = { ...current, cards: [...value.matchAll(QUOTED)].map((match) => match[1].trim()).filter(Boolean) };
    results[results.length - 1] = current;
  }
  return results.length ? { title, page, results } : null;
}

const normalize = (text: string) => text.toLowerCase().replace(/[…\s]+$/u, '').replace(/\s+/g, ' ').trim();

/** A card name from the week file links every mine task whose title starts with it (case-insensitive, "…" allowed). */
const linkedTo = (cards: readonly string[], task: DTask) => {
  const title = normalize(task.title);
  return cards.some((card) => { const prefix = normalize(card); return prefix.length > 0 && title.startsWith(prefix); });
};

export function weekProgress(plan: WeekPlan | null | undefined, mine: readonly DTask[], weekStartDate: string, completedDate: (task: DTask) => string | null): HqWeek | null {
  if (!plan) return null;
  const results = plan.results.map((result): HqWeekResult => {
    const linked = mine.filter((task) => linkedTo(result.cards, task));
    const done = linked.filter((task) => task.state === 'done' && (completedDate(task) ?? '') >= weekStartDate).length;
    const open = linked.filter((task) => task.state !== 'done').length;
    return { title: result.title, goal: result.goal, check: result.check, done, open };
  });
  return { title: plan.title, page: plan.page, results };
}
