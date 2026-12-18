import { createRoot } from 'react-dom/client';
import './styles.css';
import { listenTo, loadSaved, view } from './lib/host';

document.documentElement.classList.add('view-' + view);
document.title = view === 'panel' ? 'AQW Companion' : 'AQW Companion card';
// A restored backup replaces what both windows show.
listenTo('user-imported', () => location.reload());
// Each window loads only its own code: the card never parses the panel's pages.
const page = view === 'panel'
  ? import('./panel/Panel').then(m => <m.Panel />)
  : import('./card/Card').then(m => <m.Card />);
Promise.all([page, loadSaved()]).then(([el]) => createRoot(document.getElementById('root')!).render(el));
