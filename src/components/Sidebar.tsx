/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Activity,
  History,
  Home,
  Info,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import React from 'react';
import { useArchive } from '../hooks/useArchive';
import type { AppSection } from '../state/ArchiveContext';
import { BrandLogo } from './BrandLogo';
import { t, type TextKey } from '../../shared/i18n';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenAbout: () => void;
}

const NAV_ITEMS: Array<{
  id: AppSection;
  label: TextKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Accueil', icon: Home },
  { id: 'operations', label: 'Opérations', icon: Activity },
  { id: 'history', label: 'Historique', icon: History },
  { id: 'settings', label: 'Paramètres', icon: Settings },
];

export function Sidebar({ mobileOpen, onCloseMobile, onOpenAbout }: SidebarProps) {
  const { activeSection, setActiveSection, activeJobsCount, settings, updateSettings, appInfo } =
    useArchive();

  const handleSelect = (id: AppSection) => {
    setActiveSection(id);
    onCloseMobile();
  };

  const toggleTheme = () => {
    void updateSettings('theme', settings.theme === 'dark' ? 'light' : 'dark');
  };

  const content = (
    <div className="flex h-full flex-col bg-white dark:bg-[#141921] border-r border-slate-200 dark:border-[#232B38] select-none">
      {/* En-tête de la fenêtre applicative */}
      <div className="flex items-center justify-between h-14 px-5 border-b border-slate-200/80 dark:border-[#232B38]">
        <button
          type="button"
          onClick={() => handleSelect('home')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <BrandLogo className="w-6 h-6 shrink-0" />
          <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-[#E6ECF2]">
            Project Archive
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={t('Fermer le menu')}
          className="md:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#1A212C]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation principale */}
      <nav aria-label={t('Navigation principale')} className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-[13.5px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-slate-100 dark:bg-[#1A212C] text-slate-900 dark:text-[#E6ECF2] font-semibold'
                  : 'text-slate-600 dark:text-[#9BA7B8] hover:bg-slate-50 dark:hover:bg-[#1A212C]/60 hover:text-slate-900 dark:hover:text-[#E6ECF2] font-medium'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-400 dark:text-[#768396]'
                  }`}
                />
                <span>{t(item.label)}</span>
              </span>

              {item.id === 'operations' && activeJobsCount > 0 && (
                <span
                  aria-label={t('{0} active(s)', activeJobsCount)}
                  className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400 font-medium"
                >
                  {activeJobsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Utilitaires en bas de barre latérale */}
      <div className="px-3 py-3 border-t border-slate-200/80 dark:border-[#232B38] space-y-1">
        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-md text-[13px] font-medium text-slate-600 dark:text-[#9BA7B8] hover:bg-slate-50 dark:hover:bg-[#1A212C]/60 hover:text-slate-900 dark:hover:text-[#E6ECF2] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="flex items-center gap-2.5">
            {settings.theme === 'dark' ? (
              <Sun className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" />
            ) : (
              <Moon className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span>{settings.theme === 'dark' ? t('Thème clair') : t('Thème sombre')}</span>
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenAbout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[12.5px] font-medium text-slate-500 dark:text-[#768396] hover:bg-slate-50 dark:hover:bg-[#1A212C]/60 hover:text-slate-800 dark:hover:text-[#E6ECF2] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>{t('À propos{0}', appInfo ? ` · v${appInfo.version}` : '')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Barre latérale fixe desktop */}
      <aside className="hidden md:block w-[236px] shrink-0 h-full">{content}</aside>

      {/* Tiroir mobile / petite fenêtre */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[256px] max-w-[82vw] h-full z-10 shadow-xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
