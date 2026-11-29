// Every Taska project not claimed by a Vault page becomes its own direction.
// Vault pages may also list paused/future projects (own directions) and hide a direction entirely.
import type { RuleDirection } from './types.js';

const IGNORED_PREFIX = '[SMOKE';
const key = (name: string) => name.trim().toLowerCase();

function splitStatusProjects(vault: readonly RuleDirection[]): RuleDirection[] {
  const seen = new Set<string>();
  const extra: RuleDirection[] = [];
  for (const [status, pick] of [['paused', (d: RuleDirection) => d.pausedProjects ?? []], ['future', (d: RuleDirection) => d.futureProjects ?? []]] as const) {
    for (const name of vault.flatMap(pick).map((item) => item.trim())) {
      if (!name || seen.has(key(name))) continue;
      seen.add(key(name));
      extra.push({ id: `project:${name}`, name, status, currentPage: null, nextStep: null, projects: [name] });
    }
  }
  return extra;
}

export function mergeDirections(vaultDirections: readonly RuleDirection[], projectNames: readonly string[]): RuleDirection[] {
  const extra = splitStatusProjects(vaultDirections);
  const own = new Set(extra.map((direction) => key(direction.name)));
  // Paused/future projects are not part of the page's direction.
  const pages = vaultDirections.map((direction) => ({ ...direction, projects: direction.projects.filter((name) => !own.has(key(name))) }));
  const claimed = new Set([...pages.flatMap((direction) => direction.projects.map(key)), ...own]);
  const visible = pages.filter((direction) => direction.status !== 'hidden');
  const unique = new Map<string, string>();
  for (const raw of projectNames) {
    const name = raw.trim();
    if (!name || name.toUpperCase().startsWith(IGNORED_PREFIX) || claimed.has(key(name)) || unique.has(key(name))) continue;
    unique.set(key(name), name);
  }
  const fromProjects = [...unique.values()].sort((a, b) => a.localeCompare(b, 'ru'))
    .map((name): RuleDirection => ({ id: `project:${name}`, name, currentPage: null, nextStep: null, projects: [name] }));
  return [...visible, ...fromProjects, ...extra];
}
