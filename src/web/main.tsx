import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './styles-tablet.css';
import './styles-phone.css';
import './styles-practice.css';
import { installErrorReporting } from './errorReport';
import { LangProvider } from './i18n';

installErrorReporting();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <App />
    </LangProvider>
  </StrictMode>,
);
