/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Folder } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useArchive } from '../hooks/useArchive';
import { errorMessage } from '../services/archiveService';
import { t } from '../../shared/i18n';

interface DestinationPickerProps {
  value: string;
  onChange: (path: string) => void;
  label?: string;
  /** Attend la fin de la saisie avant de transmettre la valeur. */
  commitOnBlur?: boolean;
  suggestions?: boolean;
}

export function DestinationPicker({
  value,
  onChange,
  label = t('Dossier de destination'),
  commitOnBlur = false,
  suggestions = true,
}: DestinationPickerProps) {
  const { service, appInfo, notify } = useArchive();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onChange(next);
    if (commitOnBlur) setDraft(value);
  };

  const browse = () => {
    service.selectDestination(value || undefined).then(
      (path) => path && onChange(path),
      (error) => notify({ title: t('Sélection impossible'), description: errorMessage(error), tone: 'error' })
    );
  };

  return (
    <div className="space-y-2">
      <label className="block text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">{label}</label>

      <div className="flex items-stretch gap-2">
        <div className="flex flex-1 min-w-0 items-center gap-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] px-3 py-2 focus-within:border-blue-500 dark:focus-within:border-blue-400 transition-colors">
          <Folder className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={draft}
            title={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (!commitOnBlur) onChange(e.target.value);
            }}
            onBlur={commitOnBlur ? commit : undefined}
            onKeyDown={(e) => {
              if (commitOnBlur && e.key === 'Enter') commit();
            }}
            placeholder={t('Choisir un dossier…')}
            aria-label={label}
            className="w-full min-w-0 bg-transparent text-[13px] font-mono text-slate-900 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={browse}
          aria-label={t('Parcourir : {0}', label)}
          className="px-3 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[12.5px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {t('Parcourir')}
        </button>
      </div>

      {suggestions && (
        <div className="flex flex-wrap gap-1.5">
          {appInfo?.suggestedDestinations.map((preset) => {
            const isSelected = value === preset.path;
            return (
              <button
                key={preset.path}
                type="button"
                title={preset.path}
                aria-pressed={isSelected}
                onClick={() => onChange(preset.path)}
                className={`px-2 py-1 rounded text-[11.5px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                  isSelected
                    ? 'border-blue-500/50 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#1A212C] text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2]'
                }`}
              >
                {t(preset.label)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
