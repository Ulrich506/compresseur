/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { X } from 'lucide-react';
import type { AppInfo } from '../../shared/contracts';
import { READABLE_FORMATS } from '../data/formats';
import { useDialog } from '../hooks/useDialog';
import { BrandLogo } from './BrandLogo';
import { t } from '../../shared/i18n';

const PUBLISHER = 'RAUV SOCIETY';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  appInfo: AppInfo | null;
}

export function AboutModal({ open, onClose, appInfo }: AboutModalProps) {
  const dialogRef = useDialog<HTMLDivElement>(open, onClose);
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-title"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-[520px] rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-[#232B38]">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="w-6 h-6" />
            <h2 id="about-title" className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              {t('À propos de Project Archive')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Fermer')}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A212C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-[13px] text-slate-600 dark:text-[#9BA7B8] leading-relaxed">
          <p>
            <strong className="text-slate-900 dark:text-[#E6ECF2]">
              {t('Version {0}', appInfo?.version ?? t('inconnue'))}
            </strong>{' '}{t('· Compression et décompression locales de fichiers et de dossiers.')}
          </p>
          <p>
            {t('Édité par {0}', PUBLISHER)} · © 2026 {PUBLISHER}
          </p>
          <ul className="list-disc pl-4 space-y-1 text-[12.5px] border-t border-slate-100 dark:border-[#1F2733] pt-3.5">
            <li>{t('Lecture et extraction : {0}.', t(READABLE_FORMATS))}</li>
            <li>{t('Création : ZIP, TAR.ZST, TAR.GZ et 7Z.')}</li>
            <li>{t('Vos fichiers d’origine ne sont jamais modifiés ni supprimés.')}</li>
            <li>{t(
              appInfo?.onlineLicenceCheck
                ? 'Aucun compte, aucune télémétrie. Seule une licence installée entraîne une connexion : la liste publique des révocations.'
                : 'Aucun compte, aucune télémétrie, aucune connexion réseau.'
            )}</li>
          </ul>
          <p className="text-[12px] text-slate-500 dark:text-[#768396] border-t border-slate-100 dark:border-[#1F2733] pt-3.5">
            {t('Lecture RAR : code UnRAR © Alexander Roshal, utilisé pour l’extraction uniquement. Les licences des composants tiers sont fournies avec l’application.')}
          </p>
        </div>

        <div className="flex justify-end px-5 py-3.5 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C]">
          <button
            type="button"
            onClick={onClose}
            data-autofocus
            className="px-4 py-2 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[13px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
          >
            {t('Fermer')}
          </button>
        </div>
      </div>
    </div>
  );
}
