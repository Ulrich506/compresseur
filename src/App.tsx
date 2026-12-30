/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Menu } from 'lucide-react';
import { useState } from 'react';
import { AboutModal } from './components/AboutModal';
import { PasswordModal } from './components/PasswordModal';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { useArchive } from './hooks/useArchive';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { OperationsPage } from './pages/OperationsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { ArchiveService } from './services/archiveService';
import { ArchiveProvider, type AppSection } from './state/ArchiveContext';
import { t, translateMessage, type TextKey } from '../shared/i18n';

const SECTION_META: Record<AppSection, { title: TextKey; subtitle: TextKey }> = {
  home: {
    title: 'Accueil',
    subtitle: 'Compressez vos fichiers et dossiers ou inspectez une archive avant extraction.',
  },
  operations: {
    title: 'Opérations',
    subtitle: 'Suivi en temps réel des traitements et relance après erreur.',
  },
  history: {
    title: 'Historique',
    subtitle: 'Journal local de vos opérations passées sans impact sur les fichiers.',
  },
  settings: {
    title: 'Paramètres',
    subtitle: 'Préférences d’archivage, gestion des ressources et confidentialité locale.',
  },
};

function AppShell() {
  const { service, activeSection, activeJobsCount, setActiveSection, appInfo, passwordRetry, submitPasswordRetry } =
    useArchive();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const meta = SECTION_META[activeSection];

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F4F5F7] dark:bg-[#0D1117] text-slate-900 dark:text-[#E6ECF2]">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenAbout={() => setAboutOpen(true)}
      />

      <div className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
        {/* Barre supérieure contextuelle */}
        <header className="flex items-center justify-between gap-4 h-14 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-[#232B38] bg-white/95 dark:bg-[#141921]/95 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('Ouvrir le menu de navigation')}
              className="md:hidden p-1.5 rounded-md text-slate-600 dark:text-[#9BA7B8] hover:bg-slate-100 dark:hover:bg-[#1A212C] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-[16px] font-semibold tracking-tight text-slate-900 dark:text-[#E6ECF2] truncate">
              {t(meta.title)}
            </h1>
            <span className="hidden lg:inline text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
              ·
            </span>
            <p className="hidden lg:inline text-[13px] text-slate-500 dark:text-[#768396] truncate">
              {t(meta.subtitle)}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeJobsCount > 0 && activeSection !== 'operations' && (
              <button
                type="button"
                onClick={() => setActiveSection('operations')}
                className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
              >
                {t(activeJobsCount > 1 ? '{0} opérations actives' : '{0} opération active', activeJobsCount)}
              </button>
            )}
          </div>
        </header>

        {appInfo?.engineAltered && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-3 border-b border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-[13px] text-red-900 dark:text-red-200 shrink-0"
          >
            <p className="min-w-0 flex-1 basis-72">
              {translateMessage(appInfo.engineError ?? '')} {t('Vos fichiers et vos archives ne sont pas concernés.')}
            </p>
            <button
              type="button"
              onClick={() => void service.openDownloadPage().catch(() => {})}
              className="px-3 py-1.5 rounded-md bg-red-700 hover:bg-red-800 text-white text-[12.5px] font-medium cursor-pointer whitespace-nowrap"
            >
              {t('Ouvrir la page officielle')}
            </button>
          </div>
        )}

        {/* Zone principale défilable */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-[1240px] mx-auto w-full">
            {/* L'Accueil reste monté : la sélection survit à un changement de page. */}
            <div hidden={activeSection !== 'home'}>
              <HomePage />
            </div>
            {activeSection === 'operations' && <OperationsPage />}
            {activeSection === 'history' && <HistoryPage />}
            {activeSection === 'settings' && <SettingsPage />}
          </div>
        </main>
      </div>

      <ToastContainer />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} appInfo={appInfo} />
      {passwordRetry && (
        <PasswordModal
          name={passwordRetry.name}
          message={t('Le mot de passe n’est jamais conservé. Saisissez-le à nouveau pour recommencer l’opération.')}
          actionLabel={t('Recommencer')}
          onSubmit={submitPasswordRetry}
          onClose={() => submitPasswordRetry(null)}
        />
      )}
    </div>
  );
}

export default function App({ service }: { service: ArchiveService }) {
  return (
    <ArchiveProvider service={service}>
      <AppShell />
    </ArchiveProvider>
  );
}
