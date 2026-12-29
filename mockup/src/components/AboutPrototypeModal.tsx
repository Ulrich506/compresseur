/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface AboutPrototypeModalProps {
  open: boolean;
  onClose: () => void;
}

export function AboutPrototypeModal({ open, onClose }: AboutPrototypeModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-proto-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[520px] rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-[#232B38]">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="w-6 h-6" />
            <h2
              id="about-proto-title"
              className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2]"
            >
              À propos du prototype Project Archive
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A212C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-[13px] text-slate-600 dark:text-[#9BA7B8] leading-relaxed">
          <p>
            Cette interface est un prototype interactif de référence conçu pour le futur logiciel
            desktop <strong className="text-slate-900 dark:text-[#E6ECF2]">Project Archive</strong>{' '}
            (architecture cible : Electron + React + TypeScript + Rust).
          </p>

          <div className="space-y-2 border-t border-slate-100 dark:border-[#1F2733] pt-3.5">
            <h3 className="text-[12.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              Comportements réels dans ce prototype
            </h3>
            <ul className="list-disc pl-4 space-y-1 text-[12.5px]">
              <li>Lecture locale des noms, types, tailles et arborescences déposées.</li>
              <li>Navigation persistante sans interruption des opérations simulées.</li>
              <li>Historique local et préférences conservés via localStorage.</li>
              <li>Thèmes clair et sombre conçus indépendamment.</li>
            </ul>
          </div>

          <div className="space-y-2 border-t border-slate-100 dark:border-[#1F2733] pt-3.5">
            <h3 className="text-[12.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              Comportements simulés (en attente du moteur Rust)
            </h3>
            <ul className="list-disc pl-4 space-y-1 text-[12.5px]">
              <li>Compression et extraction ZIP, TAR.ZST, TAR.GZ et 7Z (aucun fichier généré).</li>
              <li>Inspection interne des archives locales déposées.</li>
              <li>Ouverture du dossier de destination et gestion du répertoire temporaire.</li>
              <li>Aucune donnée n’est envoyée vers Internet ni vers un service cloud.</li>
            </ul>
          </div>
        </div>

        <div className="flex justify-end px-5 py-3.5 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[13px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
          >
            Compris
          </button>
        </div>
      </div>
    </div>
  );
}
