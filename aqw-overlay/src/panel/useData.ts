import { useCallback, useEffect, useState } from 'react';
import { data, onProgress, percentOf, type Progress, type Status } from '../lib/data';

const LABEL: Record<string, string> = { WikiItems: 'items', Classes: 'classes', HardFarm: 'hard farms', drop_rates: 'drop rates', quests: 'quests', locations: 'maps', merge_shops: 'merge shops' };

/** Data status plus the download action, shared by the Wiki tab, Settings and the footer. */
export function useDataStatus() {
  const [status, setStatus] = useState<Status | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => { data.status().then(setStatus).catch(e => setError(String(e))); }, []);
  // Progress is broadcast to every window, so each one settles itself when an update ends,
  // whichever window started it.
  useEffect(() => {
    refresh();
    return onProgress(p => {
      if (p.stage === 'done' || p.stage === 'failed') { setProgress(null); refresh(); } else setProgress(p);
    });
  }, [refresh]);

  const update = useCallback(async () => {
    setError(null);
    setProgress({ stage: 'download', done: 0, total: 7, file: '', part: 0 });
    try { setStatus(await data.update()); } catch (e) { setError(String(e)); }
    setProgress(null);
  }, []);

  const busy = progress != null || !!status?.busy;
  const step = !progress ? '' : progress.stage === 'download'
    ? `Downloading ${LABEL[progress.file] ?? 'data'} (${progress.done + 1} of ${progress.total})`
    : progress.stage === 'import' ? 'Building the search index' : 'Done';
  return { status, busy, step, pct: percentOf(progress), error, update, refresh };
}
