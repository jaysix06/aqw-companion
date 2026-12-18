// App updates from the project's GitHub releases: when you click Check for updates, or at start
// if you turned that on in Settings (it only checks and tells you; installing is always your click).
// The Rust side checks the release's signature before installing anything.
import { useEffect, useState } from 'react';
import { call, listenTo } from './host';

export interface UpdateInfo { current: string; version: string | null; notes: string | null; date: string | null }

type State =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'current' }
  | { step: 'found'; info: UpdateInfo }
  | { step: 'installing'; done: number; total: number | null }
  | { step: 'error'; message: string };

/** The pick for checking once when the app starts. Off unless you turn it on. */
export const CHECK_AT_START = 'checkUpdatesAtStart';

/** A newer version the start-up check found, so Settings shows it without checking again. */
let found: UpdateInfo | null = null;

/** The start-up check: quiet, and only says something when there is a newer version. */
export async function checkAtStart(): Promise<UpdateInfo | null> {
  try { const info = await call<UpdateInfo>('check_update'); return (found = info.version ? info : null); } catch { return null; }
}

export function useUpdate() {
  const [version, setVersion] = useState('');
  const [state, setState] = useState<State>(() => (found ? { step: 'found', info: found } : { step: 'idle' }));
  useEffect(() => { call<string>('app_version').then(setVersion).catch(() => {}); }, []);
  useEffect(() => listenTo<[number, number | null]>('update-progress', ([done, total]) => setState({ step: 'installing', done, total })), []);

  const check = async () => {
    setState({ step: 'checking' });
    try {
      const info = await call<UpdateInfo>('check_update');
      setState(info.version ? { step: 'found', info } : { step: 'current' });
    } catch (e) { setState({ step: 'error', message: String(e) }); }
  };
  const install = async () => {
    setState({ step: 'installing', done: 0, total: null });
    try { await call('install_update'); } catch (e) { setState({ step: 'error', message: String(e) }); }
  };
  return { version, state, check, install };
}

/** "3.4 of 4.0 MB" */
export const mb = (done: number, total: number | null) =>
  `${(done / 1048576).toFixed(1)}${total ? ` of ${(total / 1048576).toFixed(1)}` : ''} MB`;
