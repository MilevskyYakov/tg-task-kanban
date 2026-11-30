// Read-only Vault reader. Never throws: failures come back as { ok: false, error }.
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { isoWeek, MONTHS_RU } from './dates.js';
import { asList, asText, parseMarkdown } from './frontmatter.js';
import type { WeekPlan } from './types.js';
import { parseWeekPlan } from './week.js';

export interface VaultDirection {
  id: string; // vault-relative path of the role: current page
  name: string;
  currentPage: string;
  nextStep: string | null;
  status: 'active' | 'paused' | 'future' | 'hidden'; // frontmatter `hq_status`
  projects: string[]; // Taska project names from frontmatter `taska:`
  pausedProjects: string[]; // `hq_paused:`
  futureProjects: string[]; // `hq_future:`
}

const STATUS_BY_WORD: Record<string, VaultDirection['status']> = { 'пауза': 'paused', 'будущее': 'future', 'скрыто': 'hidden' };

export type VaultResult =
  | { ok: true; directions: VaultDirection[]; monthGoal: string | null; week: WeekPlan | null; snapshotAt: string | null }
  | { ok: false; error: string };

const EXCLUDED_DIRS = new Set(['.git', '.obsidian', '.trash', 'graphify-out']);
const EXCLUDED_PATHS = ['_Система/Архив'];
const HEAD_BYTES = 16 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 50_000;
const BATCH = 32;
const NEXT_STEP_HEADING = /^#{1,6}\s+.*(следующ(?:ий|ие)\s+шаг|ближайш(?:ий|ие)\s+шаг)/i;

const toPosix = (value: string) => value.split(path.sep).join('/');
const isExcluded = (relative: string) => EXCLUDED_PATHS.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`));

async function listMarkdown(root: string): Promise<string[]> {
  const files: string[] = [];
  const visited = new Set<string>([await realpath(root)]);
  const enterDir = async (relative: string): Promise<void> => {
    const real = await realpath(path.join(root, relative)).catch(() => null);
    if (!real || visited.has(real)) return;
    visited.add(real);
    await walk(relative).catch(() => undefined); // unreadable subfolder: skip, keep the rest
  };
  const walk = async (relative: string): Promise<void> => {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    for (const entry of entries) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name) || isExcluded(child)) continue;
        await enterDir(child);
      } else if (entry.isSymbolicLink()) {
        if (EXCLUDED_DIRS.has(entry.name) || isExcluded(child)) continue;
        const info = await stat(path.join(root, child)).catch(() => null);
        if (info?.isDirectory()) await enterDir(child);
        else if (info?.isFile() && entry.name.endsWith('.md') && files.length < MAX_FILES) files.push(child);
      } else if (entry.isFile() && entry.name.endsWith('.md') && files.length < MAX_FILES) files.push(child);
    }
  };
  await walk('');
  return files;
}

async function readHead(file: string): Promise<{ text: string; mtimeMs: number; size: number } | null> {
  try {
    const handle = await open(file, 'r');
    try {
      const info = await handle.stat();
      const buffer = Buffer.alloc(Math.min(HEAD_BYTES, info.size));
      await handle.read(buffer, 0, buffer.length, 0);
      return { text: buffer.toString('utf8'), mtimeMs: info.mtimeMs, size: info.size };
    } finally { await handle.close(); }
  } catch { return null; }
}

const firstHeading = (body: string): string | null => {
  let fenced = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    const match = !fenced && /^#\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) return match[1].trim();
  }
  return null;
};

const cleanLine = (line: string) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s*/, '').trim();

export function sectionNextStep(body: string): string | null {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => NEXT_STEP_HEADING.test(line));
  if (start < 0) return null;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) return null;
    const cleaned = cleanLine(line);
    if (cleaned) return cleaned;
  }
  return null;
}

export function monthGoalFrom(body: string): string | null {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => /^##\s+Результат/i.test(line));
  if (start < 0) return null;
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) return null;
    const match = /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) return match[1].trim();
  }
  return null;
}

async function readMonthGoal(root: string, today: string): Promise<string | null> {
  try {
    const year = today.slice(0, 4);
    const monthIndex = Number(today.slice(5, 7)) - 1;
    const yearDir = path.join(root, 'Дневник', year);
    const folder = (await readdir(yearDir, { withFileTypes: true })).find((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && entry.name.toLowerCase() === MONTHS_RU[monthIndex]);
    if (!folder) return null;
    const source = await readFile(path.join(yearDir, folder.name, `${today.slice(0, 7)}.md`), 'utf8');
    return monthGoalFrom(parseMarkdown(source).body);
  } catch { return null; }
}

/** Working week file: `Дневник/…/YYYY-WNN.md` for the ISO week of `today`; reports under `Дневник/Штаб/` do not count. */
export function weekFileFor(files: readonly string[], today: string): string | null {
  const { year, week } = isoWeek(today);
  const name = `${year}-W${String(week).padStart(2, '0')}.md`;
  return files.find((file) => {
    const posix = toPosix(file);
    return posix.startsWith('Дневник/') && !posix.startsWith('Дневник/Штаб/') && path.posix.basename(posix) === name;
  }) ?? null;
}

async function readWeek(root: string, files: readonly string[], today: string): Promise<WeekPlan | null> {
  const relative = weekFileFor(files, today);
  if (!relative) return null;
  try {
    const source = await readFile(path.join(root, relative), 'utf8');
    return parseWeekPlan(parseMarkdown(source).body, toPosix(relative));
  } catch { return null; }
}

async function readDirection(root: string, relative: string, head: string): Promise<VaultDirection | null> {
  const headMeta = parseMarkdown(head).data;
  if (asText(headMeta.role) !== 'current') return null;
  const full = await readFile(path.join(root, relative), 'utf8');
  const { data, body } = parseMarkdown(full);
  if (!Object.hasOwn(data, 'taska')) return null; // `taska: []` is still a direction
  const id = toPosix(relative);
  return {
    id,
    name: asText(data.hq_name) ?? firstHeading(body) ?? path.basename(relative, '.md'),
    currentPage: id,
    nextStep: asText(data.hq_next) ?? sectionNextStep(body),
    status: STATUS_BY_WORD[asText(data.hq_status)?.toLowerCase() ?? ''] ?? 'active',
    projects: asList(data.taska),
    pausedProjects: asList(data.hq_paused),
    futureProjects: asList(data.hq_future)
  };
}

export async function readVault(vaultPath: string, today: string): Promise<VaultResult> {
  try {
    const root = path.resolve(vaultPath);
    if (!(await stat(root)).isDirectory()) return { ok: false, error: 'Vault path is not a directory' };
    const files = await listMarkdown(root);
    const directions: VaultDirection[] = [];
    let newest = 0;
    for (let index = 0; index < files.length; index += BATCH) {
      const batch = await Promise.all(files.slice(index, index + BATCH).map(async (relative) => {
        const head = await readHead(path.join(root, relative));
        if (!head) return null;
        if (head.mtimeMs > newest) newest = head.mtimeMs;
        if (head.size > MAX_FILE_BYTES || !head.text.replace(/^\uFEFF/, '').startsWith('---') || !/^role:\s*["']?current["']?\s*$/m.test(head.text)) return null;
        return readDirection(root, relative, head.text).catch(() => null);
      }));
      directions.push(...batch.filter((item): item is VaultDirection => item !== null));
    }
    directions.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const [monthGoal, week] = await Promise.all([readMonthGoal(root, today), readWeek(root, files, today)]);
    return { ok: true, directions, monthGoal, week, snapshotAt: newest ? new Date(newest).toISOString() : null };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ok: false, error: code ? `Vault недоступен (${code})` : 'Vault недоступен' };
  }
}
