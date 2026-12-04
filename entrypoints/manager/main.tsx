import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../src/ui/base.css';
import './manager.css';
import { ManagerApp } from './ManagerApp';
import { copy } from '../../src/i18n';

// index.html carries the Spanish defaults; the catalog follows the browser language.
document.documentElement.lang = copy.lang;
document.title = copy.manager.documentTitle;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ManagerApp />
  </React.StrictMode>,
);
