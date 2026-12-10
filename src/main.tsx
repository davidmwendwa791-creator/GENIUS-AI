import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {installViewportSync} from './lib/viewport.ts';
import './index.css';

installViewportSync();

// Installable-app support. Registration is best-effort: a browser without
// service workers, or a private-mode block, must never stop the app booting.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline shell is optional; the live app keeps working */
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
