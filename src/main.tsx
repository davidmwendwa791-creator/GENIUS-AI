import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {installViewportSync} from './lib/viewport.ts';
import './index.css';

installViewportSync();

createRoot(document.getElementById('root')!).render(<App />);
