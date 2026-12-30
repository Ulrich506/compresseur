/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../shared/i18n';

/** Chemin complet, jamais tronqué, avec copie. */
export function CopyablePath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(path).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => setCopied(false)
    );
  };
  return (
    <span className="flex items-start gap-2">
      <span className="font-mono text-[12.5px] text-slate-800 dark:text-[#C5CFDC] break-all">{path}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? t('Chemin copié') : t('Copier {0}', path)}
        title={t('Copier')}
        className="p-0.5 mt-0.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-[#E6ECF2] cursor-pointer shrink-0"
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </span>
  );
}
