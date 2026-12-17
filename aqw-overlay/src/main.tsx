import { createRoot } from 'react-dom/client';
import './styles.css';
import { view } from './lib/host';
import { Card } from './card/Card';
import { Panel } from './panel/Panel';

document.documentElement.classList.add('view-' + view);
document.title = view === 'panel' ? 'AQW Companion' : 'AQW Companion card';
createRoot(document.getElementById('root')!).render(view === 'panel' ? <Panel /> : <Card />);
