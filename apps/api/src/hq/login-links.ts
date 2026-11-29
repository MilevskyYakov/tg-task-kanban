// One-time browser login links for HQ. Kept in memory: a restart only invalidates links that live 10 minutes anyway.
import { createHash, randomBytes } from 'node:crypto';

export const LOGIN_LINK_TTL_MS = 10 * 60_000;
const MAX_PENDING = 5;

type Pending = { userId: string; expiresAt: number };
const keyOf = (token: string) => createHash('sha256').update(token).digest('hex');

export class LoginLinks {
  private readonly pending = new Map<string, Pending>();

  issue(userId: string, now = Date.now()): string {
    this.prune(now);
    while (this.pending.size >= MAX_PENDING) this.pending.delete(this.pending.keys().next().value!);
    const token = randomBytes(32).toString('base64url');
    this.pending.set(keyOf(token), { userId, expiresAt: now + LOGIN_LINK_TTL_MS });
    return token;
  }

  /** Single use: the link is gone after the first attempt, valid or not. */
  redeem(token: string, now = Date.now()): string | null {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const key = keyOf(token);
    const entry = this.pending.get(key);
    this.pending.delete(key);
    return entry && entry.expiresAt > now ? entry.userId : null;
  }

  private prune(now: number) {
    for (const [key, entry] of this.pending) if (entry.expiresAt <= now) this.pending.delete(key);
  }
}

export const loginUrl = (publicUrl: string, token: string) => `${publicUrl.replace(/\/+$/, '')}/hq?login=${token}`;
