import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { startAutoSave } from './autoSave';
import { restoreAutoSave } from './autoSavePreference';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installGlobalDiagnostics } from './diagnostics';
import { startRecoveryAutosave } from './recovery';
import './styles.css';
import './images.css';

installGlobalDiagnostics();
startRecoveryAutosave();
restoreAutoSave();
startAutoSave();

const container = document.getElementById('root');
if (!container) throw new Error('Élément #root introuvable');

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary scope="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
