/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { useArchive } from './hooks/useArchive';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { OperationsPage } from './pages/OperationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ArchiveProvider } from './state/ArchiveContext';
import { AppSection } from './types/archive';

// Translation dictionary
const TRANSLATIONS = {
  fr: {
    home: {
      title: 'Accueil',
      subtitle: 'Compressez vos fichiers et dossiers ou inspectez une archive avant extraction.',
    },
    operations: {
      title: 'Opérations',
      subtitle: 'Suivi en temps réel des traitements et reprise après erreur.',
    },
    history: {
      title: 'Historique',
      subtitle: 'Journal local de vos opérations passées sans impact sur les fichiers.',
    },
    settings: {
      title: 'Paramètres',
      subtitle: 'Préférences d\'archivage, gestion des ressources et confidentialité locale.',
    },
    browse: 'Parcourir',
    cancel: 'Annuler',
    open_folder: 'Ouvrir le dossier',
    details: 'Détails',
    no_operations: 'Aucune opération',
  },
  en: {
    home: {
      title: 'Home',
      subtitle: 'Compress your files and folders or inspect an archive before extraction.',
    },
    operations: {
      title: 'Operations',
      subtitle: 'Real-time treatment tracking and recovery from errors.',
    },
    history: {
      title: 'History',
      subtitle: 'Local journal of past operations without impact on files.',
    },
    settings: {
      title: 'Settings',
      subtitle: 'Archiving preferences, resource management and local privacy.',
    },
    browse: 'Browse',
    cancel: 'Cancel',
    open_folder: 'Open folder',
    details: 'Details',
    no_operations: 'No operations',
  },
  es: {
    home: {
      title: 'Inicio',
      subtitle: 'Comprima sus archivos y carpetas o inspeccione un archivo antes de extracción.',
    },
    operations: {
      title: 'Operaciones',
      subtitle: 'Seguimiento en tiempo real de los traitements et recovery d\'erreurs.',
    },
    history: {
      title: 'Historial',
      subtitle: 'Diario local de operaciones pasadas sin impacto en los archivos.',
    },
    settings: {
      title: 'Configuración',
      subtitle: 'Preferencias de archivo, gestión de recursos y privacidad local.',
    },
    browse: 'Examinar',
    cancel: 'Cancelar',
    open_folder: 'Abrir carpeta',
    details: 'Detalles',
    no_operations: 'Sin operaciones',
  },
};

function getSectionMeta(section: AppSection) {
  const { settings } = useArchive();
  const lang = settings.language;
  const translations: Record<string, any> = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS['fr'];
  const t = translations[section];
  return t ? { title: t.title, subtitle: t.subtitle } : { title: section, subtitle: '' };
}

function AppShell() {
  const { activeSection, activeJobsCount, setActiveSection } = useArchive();
  
const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const meta = getSectionMeta(activeSection);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F4F5F7] dark:bg-[#0D1117] text-slate-900 dark:text-[#E6ECF2]">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
        {/* Barre supérieure contextuelle */}
        <header className="flex items-center justify-between gap-4 h-14 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-[#232B38] bg-white/95 dark:bg-[#141921]/95 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu de navigation"
              className="md:hidden p-1.5 rounded-md text-slate-600 dark:text-[#9BA7B8] hover:bg-slate-100 dark:hover:bg-[#1A212C] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-[16px] font-semibold tracking-tight text-slate-900 dark:text-[#E6ECF2] truncate">
              {meta.title}
            </h1>
            <span className="hidden lg:inline text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
              ·
            </span>
            <p className="hidden lg:inline text-[13px] text-slate-500 dark:text-[#768396] truncate">
              {meta.subtitle}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeJobsCount > 0 && activeSection !== 'operations' && (
              <button
                type="button"
                onClick={() => setActiveSection('operations')}
                className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
              >
                {activeJobsCount} opération{activeJobsCount > 1 ? 's' : ''} active
              </button>
            )}
          </div>
        </header>

        {/* Zone principale défilable */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-[1240px] mx-auto w-full">
            {activeSection === 'home' && <HomePage />}
            {activeSection === 'operations' && <OperationsPage />}
            {activeSection === 'history' && <HistoryPage />}
            {activeSection === 'settings' && <SettingsPage />}
          </div>
        </main>
      </div>

      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <ArchiveProvider>
      <AppShell />
    </ArchiveProvider>
  );
}
