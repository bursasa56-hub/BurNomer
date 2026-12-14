import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { setupTelegram } from './telegram';
import './styles.css';

setupTelegram();

// the WebView restores the old scroll position on reload — disable that,
// the tutorial needs a deterministic scroll position
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
