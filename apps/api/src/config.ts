export type Config = {
  botToken: string;
  databaseUrl: string;
  sessionSecret: string;
  initDataMaxAgeSeconds: number;
  sessionMaxAgeSeconds: number;
  host: string;
  port: number;
  production: boolean;
  webhookSecret: string;
  publicUrl: string;
  publicUrlAliases?: string[];
  botUsername: string;
  telegramApiProxy?: string;
  hq?: HqConfig;
};

export type HqConfig = { ownerUserId?: string; vaultPath?: string; timezone: string; inProgressLimit: number; stallDays: number };

export const HQ_DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

// HQ settings are all optional and never fail startup: bad values fall back to defaults.
function lenientPositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value && Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function hqConfig(env: NodeJS.ProcessEnv): HqConfig {
  const timezone = env.HQ_TIMEZONE?.trim() ?? '';
  let valid = false;
  try { new Intl.DateTimeFormat('en-CA', { timeZone: timezone }); valid = Boolean(timezone); } catch { valid = false; }
  return {
    ownerUserId: /^[1-9]\d{0,18}$/.test(env.HQ_OWNER_USER_ID?.trim() ?? '') ? env.HQ_OWNER_USER_ID!.trim() : undefined,
    vaultPath: env.HQ_VAULT_PATH?.trim() || undefined,
    timezone: valid ? timezone : HQ_DEFAULT_TIMEZONE,
    inProgressLimit: lenientPositiveInteger(env.HQ_IN_PROGRESS_LIMIT, 4),
    stallDays: lenientPositiveInteger(env.HQ_STALL_DAYS, 5)
  };
}

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

function publicOrigin(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Public URL must be an absolute origin'); }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || url.hostname.includes('*') || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Public URL must be HTTPS (or loopback HTTP), without credentials, path, query or fragment');
  }
  return url.origin;
}

export function loadConfig(): Config {
  const botToken = process.env.BOT_TOKEN ?? '';
  const databaseUrl = process.env.DATABASE_URL ?? '';
  const sessionSecret = process.env.SESSION_SECRET ?? '';
  const webhookSecret = process.env.WEBHOOK_SECRET ?? '';
  if (!botToken) throw new Error('BOT_TOKEN is required');
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters');
  if (webhookSecret.length < 32) throw new Error('WEBHOOK_SECRET must contain at least 32 characters');
  const botUsername = (process.env.BOT_USERNAME ?? 'kairostask_bot').replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{5,32}$/.test(botUsername)) throw new Error('BOT_USERNAME must be a Telegram username');
  return {
    botToken,
    databaseUrl,
    sessionSecret,
    initDataMaxAgeSeconds: positiveInteger('INIT_DATA_MAX_AGE_SECONDS', 86400),
    sessionMaxAgeSeconds: positiveInteger('SESSION_MAX_AGE_SECONDS', 604800),
    host: process.env.HOST ?? '127.0.0.1',
    port: positiveInteger('PORT', 2240),
    production: process.env.NODE_ENV === 'production',
    webhookSecret,
    publicUrl: publicOrigin(process.env.PUBLIC_URL ?? 'https://task.kairos-ai.ru'),
    publicUrlAliases: process.env.PUBLIC_URL_ALIASES ? [...new Set(process.env.PUBLIC_URL_ALIASES.split(',').map(value => publicOrigin(value.trim())))] : [],
    botUsername,
    telegramApiProxy: process.env.TELEGRAM_API_PROXY || undefined,
    hq: hqConfig(process.env)
  };
}
