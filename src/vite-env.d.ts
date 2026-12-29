/// <reference types="vite/client" />

import type { ProjectArchiveApi } from '../electron/preload/api.types';

declare global {
  interface Window {
    projectArchive: ProjectArchiveApi;
  }
}
