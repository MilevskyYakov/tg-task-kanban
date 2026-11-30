// Loads the owner's data, reads the Vault and runs the pure rules.
import type { Config } from '../config.js';
import { HQ_DEFAULT_TIMEZONE } from '../config.js';
import { boardsForUser, projectsForBoard, type Database } from '../db.js';
import type { HqOverview } from './contract.js';
import { dateInTz } from './dates.js';
import { hqEvents, hqTasks, ownerName } from './queries.js';
import { mergeDirections } from './project-directions.js';
import { buildOverview } from './rules.js';
import type { RuleConfig } from './types.js';
import { readVault } from './vault.js';

export const hqOwnerId = (config: Config): string | null => config.hq?.ownerUserId ?? null;

export function ruleConfig(config: Config, ownerId: string, name: string): RuleConfig {
  return { ownerId, ownerName: name, timezone: config.hq?.timezone ?? HQ_DEFAULT_TIMEZONE, inProgressLimit: config.hq?.inProgressLimit ?? 4, stallDays: config.hq?.stallDays ?? 5 };
}

export async function loadOverview(config: Config, db: Database, ownerId: string, now = new Date()): Promise<HqOverview> {
  const settings = ruleConfig(config, ownerId, await ownerName(db, ownerId));
  const boards = (await boardsForUser(db, ownerId)).filter((board) => board.status === 'active');
  const [tasks, projects] = await Promise.all([
    hqTasks(db, ownerId, settings.timezone),
    Promise.all(boards.map((board) => projectsForBoard(db, ownerId, board.id)))
  ]);
  const events = await hqEvents(db, tasks.map((task) => task.id), settings.timezone);
  const today = dateInTz(now, settings.timezone) ?? now.toISOString().slice(0, 10);
  const vaultPath = config.hq?.vaultPath;
  const vault = vaultPath ? await readVault(vaultPath, today) : { ok: false as const, error: 'HQ_VAULT_PATH не задан' };
  const directions = mergeDirections(vault.ok ? vault.directions : [], [...projects.flat().map((project) => String(project.name)), ...tasks.map((task) => task.projectName ?? '')]);
  return buildOverview({
    tasks, events, now, config: settings, boards: boards.length,
    directions,
    monthGoal: vault.ok ? vault.monthGoal : null,
    week: vault.ok ? vault.week : null,
    vault: vault.ok ? { ok: true, snapshotAt: vault.snapshotAt, error: null } : { ok: false, snapshotAt: null, error: vault.error }
  });
}
