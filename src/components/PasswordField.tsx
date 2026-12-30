/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../shared/i18n';

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

export function PasswordField({ id, label, value, onChange, placeholder, autoFocus }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
        {label}
      </label>
      <div className="flex items-center rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] overflow-hidden focus-within:border-blue-500 dark:focus-within:border-blue-400">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          data-autofocus={autoFocus || undefined}
          className="w-full min-w-0 bg-transparent px-3 py-2 text-[13px] text-slate-900 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? t('Masquer le mot de passe') : t('Afficher le mot de passe')}
          className="px-2.5 py-2 text-slate-400 hover:text-slate-800 dark:hover:text-[#E6ECF2] cursor-pointer shrink-0"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}
