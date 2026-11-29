// How the app is entered: HQ opens by path /hq or by the Telegram link ?startapp=hq.

export const HQ_START_PARAM = 'hq';

/** In-app navigation (?startapp= in the URL) wins over the Telegram launch parameter, which stays the same for the whole session. */
export function startParamFrom(search: string, telegramStartParam?: string): string | undefined {
  return new URLSearchParams(search).get('startapp') ?? telegramStartParam ?? undefined;
}

export const isHqEntry = (pathname: string, startParam?: string): boolean =>
  pathname === '/hq' || startParam === HQ_START_PARAM;
