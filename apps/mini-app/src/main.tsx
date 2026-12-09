import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { setupTelegram } from './telegram';
import './styles.css';

setupTelegram();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
