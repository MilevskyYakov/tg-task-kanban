// Normalized inputs for the pure HQ rules (rules.ts). No DB or fs types leak in here.
import type { HqTask, HqTaskStatus } from './contract.js';

export interface RuleTask {
  id: string;
  boardId: string;
  boardName: string;
  title: string;
  description: string | null;
  status: HqTaskStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  projectName: string | null;
  deadline: string | null; // YYYY-MM-DD in HQ timezone
  createdAt: string; // ISO
  completedAt: string | null; // ISO
  issueUrl: string | null;
  blockedByTaskId: string | null;
  version: string;
  importance: boolean | null;
  urgency: boolean | null;
}

export interface RuleEventState { deadline: string | null; status: string | null; assigneeId: string | null }

export interface RuleEvent {
  taskId: string;
  boardId: string;
  at: string; // ISO
  actorId: string;
  actorName: string;
  action: string; // created | updated | blocker_set | ...
  before: RuleEventState | null;
  after: RuleEventState | null;
}

export type RuleDirectionStatus = 'active' | 'paused' | 'future' | 'hidden';

export interface RuleDirection {
  id: string;
  name: string;
  status?: RuleDirectionStatus; // default active; hidden is dropped before the rules run
  pausedProjects?: string[]; // Taska projects that become their own paused directions
  futureProjects?: string[];
  currentPage: string | null;
  nextStep: string | null;
  projects: string[];
}

export interface RuleConfig { ownerId: string; ownerName: string; timezone: string; inProgressLimit: number; stallDays: number }

export interface RuleInput {
  tasks: RuleTask[];
  events: RuleEvent[];
  directions: RuleDirection[];
  now: Date;
  config: RuleConfig;
  monthGoal: string | null;
  boards: number;
  vault: { ok: boolean; snapshotAt: string | null; error: string | null };
}

/** Task view plus internal fields the rules need; stripped before leaving rules.ts. */
export interface DTask extends HqTask {
  importance: boolean | null;
  urgency: boolean | null;
  createdAt: string;
  completedAt: string | null;
  blocked: boolean;
  lastEventMs: number | null;
}

export const NO_DIRECTION_ID = 'none';
export const NO_DIRECTION_NAME = 'Без направления';
