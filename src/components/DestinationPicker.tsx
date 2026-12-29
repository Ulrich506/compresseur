/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Folder } from 'lucide-react';
import { DEFAULT_DESTINATION_OPTIONS } from '../data/demoData';

interface DestinationPickerProps {
  value: string;
  onChange: (path: string) => void;
  label?: string;
}

export function DestinationPicker({
  value,
  onChange,
  label = 'Dossier de destination',
}: DestinationPickerProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
          {label}
        </label>
        <span className="text-[11.5px] text-slate-500 dark:text-[#768396]">Chemin local</span>
      </div>

      <div className="flex items-center gap-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] px-3 py-2 focus-within:border-blue-500 dark:focus-within:border-blue-400 transition-colors">
        <Folder className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" aria-hidden="true" />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="~/Documents/Archives"
          aria-label={label}
          className="w-full min-w-0 bg-transparent text-[13px] font-mono text-slate-900 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {DEFAULT_DESTINATION_OPTIONS.map((preset) => {
          const isSelected = value === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => onChange(preset)}
              className={`px-2 py-1 rounded text-[11.5px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                isSelected
                  ? 'border-blue-500/50 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#1A212C] text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2]'
              }`}
            >
              {preset.replace('~/', '')}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => {
          window.electronAPI.dialog.openDirectory().then((path) => {
            if (path && !path.canceled) onChange(path.filePaths?.[0] || '');
          });
        }}
        className="px-2 py-1 rounded text-[11.5px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 border border-dashed border-slate-300 dark:border-[#2A3342] bg-transparent text-slate-500 dark:text-[#768396] hover:bg-slate-50/20 dark:hover:bg-[#1A212C]/20 cursor-pointer"
      >
        Manuel
      </button>
    </div>
  );
}
