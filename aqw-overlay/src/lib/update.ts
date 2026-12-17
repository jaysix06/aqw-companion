// App updates from the project's GitHub releases, only when you click Check for updates.
// The Rust side checks the release's signature before installing anything.
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { inApp } from './host';
import { listenTo } from './guides';

export interface UpdateInfo { current: string; version: string | null; notes: string | null; date: string | null }

type State =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'current' }
  | { step: 'found'; info: UpdateInfo }
  | { step: 'installing'; done: number; total: number | null }
  | { step: 'error'; message: string };

// Browser preview: pretend a newer version is out, so the screens can be seen.
const preview = { current: '0.2.0', version: '0.2.1', notes: 'Sample notes for the preview.', date: null };

export function useUpdate() {
  const [version, setVersion] = useState(inApp ? '' : preview.current);
  const [state, setState] = useState<State>({ step: 'idle' });
  useEffect(() => { if (inApp) invoke<string>('app_version').then(setVersion).catch(() => {}); }, []);
  useEffect(() => listenTo<[number, number | null]>('update-progress', ([done, total]) => setState({ step: 'installing', done, total })), []);

  const check = async () => {
    setState({ step: 'checking' });
    try {
      const info = inApp ? await invoke<UpdateInfo>('check_update') : (await new Promise(r => setTimeout(r, 400)), preview);
      setState(info.version ? { step: 'found', info } : { step: 'current' });
    } catch (e) { setState({ step: 'error', message: String(e) }); }
  };
  const install = async () => {
    setState({ step: 'installing', done: 0, total: null });
    try { if (inApp) await invoke('install_update'); } catch (e) { setState({ step: 'error', message: String(e) }); }
  };
  return { version, state, check, install };
}

/** "3.4 of 4.0 MB" */
export const mb = (done: number, total: number | null) =>
  `${(done / 1048576).toFixed(1)}${total ? ` of ${(total / 1048576).toFixed(1)}` : ''} MB`;
