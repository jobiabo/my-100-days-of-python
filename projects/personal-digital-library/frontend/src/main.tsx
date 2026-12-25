import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { PwaUpdater } from './app/PwaUpdater';
import './styles/tokens.css';
import './styles/base.css';
import './components/ui.css';
import './app/shell.css';
import './features/library/library.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
    <PwaUpdater />
  </StrictMode>,
);
