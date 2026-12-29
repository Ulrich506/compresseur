import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { createElectronArchiveService } from './services/archiveService';

createRoot(document.getElementById('root')!).render(
  <App service={createElectronArchiveService(window.projectArchive)} />
);
