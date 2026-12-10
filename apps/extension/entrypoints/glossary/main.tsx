import React from 'react';
import ReactDOM from 'react-dom/client';

import '../popup/style.css';
import GlossaryPage from './GlossaryPage';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GlossaryPage />
  </React.StrictMode>,
);
