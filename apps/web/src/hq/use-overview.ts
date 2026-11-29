import { useCallback, useEffect, useRef, useState } from 'react';
import type { HqOverview } from './contract';
import { HqHttpError } from './api';

export type OverviewState = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'error' } | { kind: 'ready'; overview: HqOverview };

/** Loads the overview; `reload` refetches without dropping the shown data (no skeleton flash). */
export function useOverview(load: () => Promise<HqOverview>): { state: OverviewState; reload: () => Promise<void>; retry: () => void } {
  const [state, setState] = useState<OverviewState>({ kind: 'loading' });
  const generation = useRef(0);
  const fetchNow = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const overview = await load();
      if (mine === generation.current) setState({ kind: 'ready', overview });
    } catch (error) {
      if (mine !== generation.current) return;
      if (error instanceof HqHttpError && error.status === 404) setState({ kind: 'unavailable' });
      else setState((current) => current.kind === 'ready' ? current : { kind: 'error' });
    }
  }, [load]);
  useEffect(() => { void fetchNow(); }, [fetchNow]);
  const retry = useCallback(() => { setState({ kind: 'loading' }); void fetchNow(); }, [fetchNow]);
  return { state, reload: fetchNow, retry };
}
