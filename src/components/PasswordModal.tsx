/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { useDialog } from '../hooks/useDialog';
import { PasswordField } from './PasswordField';
import { t } from '../../shared/i18n';

interface PasswordModalProps {
  name: string;
  message: string;
  actionLabel: string;
  onSubmit: (password: string) => void;
  onClose: () => void;
}

export function PasswordModal({ name, message, actionLabel, onSubmit, onClose }: PasswordModalProps) {
  const [password, setPassword] = useState('');
  const dialogRef = useDialog<HTMLFormElement>(true, onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-title"
      onClick={onClose}
    >
      <form
        ref={dialogRef}
        className="w-full max-w-[440px] rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (password) onSubmit(password);
        }}
      >
        <div className="p-5 space-y-4">
          <div>
            <h2 id="password-title" className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              {t('Mot de passe requis')}
            </h2>
            <p className="mt-0.5 text-[12.5px] font-mono text-slate-500 dark:text-[#768396] break-all">{name}</p>
          </div>
          <p className="text-[12.5px] text-slate-600 dark:text-[#9BA7B8]">{message}</p>
          <PasswordField id="modal-password" label={t('Mot de passe')} value={password} onChange={setPassword} autoFocus />
        </div>
        <div className="flex justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] text-[13px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-100 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
          >
            {t('Annuler')}
          </button>
          <button
            type="submit"
            disabled={!password}
            className="px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[13px] font-medium transition-colors cursor-pointer"
          >
            {actionLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
