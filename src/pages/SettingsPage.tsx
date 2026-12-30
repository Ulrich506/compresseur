/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Moon, RotateCcw, Sun, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CopyablePath } from '../components/CopyablePath';
import { LicenceSection } from '../components/LicenceSection';
import { DestinationPicker } from '../components/DestinationPicker';
import { COMPRESSION_LEVELS, FORMAT_DEFINITIONS } from '../data/formats';
import { useArchive } from '../hooks/useArchive';
import {
  CONCURRENCY_CHOICES,
  type AppInfo,
  type AppSettings,
  type SecurityLimits,
} from '../../shared/contracts';
import { LANGUAGES, t, translateMessage, type Language, type TextKey } from '../../shared/i18n';

interface SettingRowProps {
  title: string;
  description: string;
  control: React.ReactNode;
}

function SettingRow({ title, description, control }: SettingRowProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4 border-b border-slate-100 dark:border-[#1F2733] last:border-b-0">
      <div className="min-w-0 pr-4">
        <p className="text-[13.5px] font-medium text-slate-900 dark:text-[#E6ECF2]">{title}</p>
        <p className="mt-0.5 text-[12.5px] text-slate-500 dark:text-[#768396] leading-snug">
          {description}
        </p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}

function ToggleSwitch({ checked, onChange, label }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
        checked ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-200 dark:bg-[#2A3342]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

const GIO = 1024 ** 3;

const LIMIT_FIELDS: Array<{ key: keyof SecurityLimits; label: TextKey; unit: TextKey; factor: number; min: number; max: number }> = [
  { key: 'maxEntries', label: 'Nombre d’éléments', unit: 'éléments', factor: 1, min: 1, max: 10_000_000 },
  { key: 'maxTotalBytes', label: 'Volume décompressé', unit: 'Go', factor: GIO, min: 1, max: 65_536 },
  { key: 'maxRatio', label: 'Taux de compression', unit: 'pour 1', factor: 1, min: 10, max: 1_000_000 },
  { key: 'maxDurationSeconds', label: 'Durée', unit: 'heures', factor: 3600, min: 1, max: 720 },
];

interface LimitFieldProps {
  field: (typeof LIMIT_FIELDS)[number];
  value: number;
  onCommit: (value: number) => void;
}

/** Saisie validée à la sortie du champ ; hors bornes, l'ancienne valeur est rétablie. */
function LimitField({ field, value, onCommit }: LimitFieldProps) {
  const shown = String(Math.round(value / field.factor));
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    const next = Number(draft);
    if (Number.isInteger(next) && next >= field.min && next <= field.max) {
      if (draft !== shown) onCommit(next * field.factor);
    } else {
      setDraft(shown);
    }
  };
  return (
    <label className="block text-[12px] text-slate-500 dark:text-[#768396]">
      {t(field.label)}
      <span className="mt-1 flex items-center rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] focus-within:border-blue-500">
        <input
          type="number"
          min={field.min}
          max={field.max}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          className="w-full min-w-0 bg-transparent px-3 py-1.5 text-[13px] font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2] focus:outline-none"
        />
        <span className="px-2.5 whitespace-nowrap">{t(field.unit)}</span>
      </span>
    </label>
  );
}

/** Diagnostic copiable : versions et état du moteur, sans aucun chemin. */
function diagnosticText(info: AppInfo): string {
  return [
    `Project Archive ${info.version}`,
    t('Moteur : {0}', info.engineVersion ?? t('indisponible ({0})', translateMessage(info.engineError ?? ''))),
    `Electron ${info.electron} · Chromium ${info.chromium}`,
    t('Système : {0} {1}', info.platform, info.arch),
    t('Formats : {0}', Object.keys(info.formats).join(', ') || t('aucun')),
  ].join('\n');
}

export function SettingsPage() {
  const {
    settings,
    updateSettings,
    resetSettings,
    clearHistory,
    cleanTemporaryFiles,
    history,
    appInfo,
    notify,
  } = useArchive();

  const copyDiagnostic = (info: AppInfo) => {
    navigator.clipboard.writeText(diagnosticText(info)).then(
      () => notify({ title: t('Diagnostic copié'), tone: 'success' }),
      () => notify({ title: t('Copie impossible'), tone: 'error' })
    );
  };

  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  return (
    <div className="space-y-6 max-w-[920px]">
      {/* Général */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          {t('Général')}
        </h2>

        <div>
          <SettingRow
            title={t('Langue de l’interface')}
            description={t('S’applique immédiatement à toute l’application et aux dialogues.')}
            control={
              <select
                id="language-select"
                value={settings.language}
                onChange={(e) => updateSettings('language', e.target.value as Language)}
                aria-label={t('Langue')}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {LANGUAGES.map(({ id, label }) => (
                  <option key={id} value={id} lang={id}>
                    {label}
                  </option>
                ))}
              </select>
            }
          />

          <SettingRow
            title={t('Apparence')}
            description={t('Deux palettes dédiées, pensées pour un usage desktop prolongé.')}
            control={
              <div className="inline-flex items-center p-1 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#0D1117]">
                <button
                  type="button"
                  onClick={() => updateSettings('theme', 'light')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12.5px] font-medium transition-colors cursor-pointer ${
                    settings.theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-[#9BA7B8] dark:hover:text-[#E6ECF2]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>{t('Clair')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings('theme', 'dark')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12.5px] font-medium transition-colors cursor-pointer ${
                    settings.theme === 'dark'
                      ? 'bg-[#1A212C] text-[#E6ECF2] shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-[#9BA7B8] dark:hover:text-[#E6ECF2]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>{t('Sombre')}</span>
                </button>
              </div>
            }
          />

          <div className="py-4 border-b border-slate-100 dark:border-[#1F2733]">
            <DestinationPicker
              label={t('Dossier de destination par défaut')}
              value={settings.defaultDestination}
              commitOnBlur
              onChange={(val) => updateSettings('defaultDestination', val)}
            />
          </div>

          <SettingRow
            title={t('Comportement après le lancement')}
            description={t('Restez sur l’Accueil, basculez vers Opérations ou ouvrez le résultat une fois terminé.')}
            control={
              <select
                value={settings.afterOperation}
                onChange={(e) =>
                  updateSettings('afterOperation', e.target.value as AppSettings['afterOperation'])
                }
                aria-label={t('Comportement après lancement')}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                <option value="stay">{t('Rester sur l’Accueil')}</option>
                <option value="open_operations">{t('Ouvrir la vue Opérations')}</option>
                <option value="open_destination">
                  {t('Ouvrir le dossier à la fin')}
                </option>
              </select>
            }
          />

          <SettingRow
            title={t('Notifications discrètes')}
            description={t('Affiche les confirmations de lancement, fin ou annulation d’opération.')}
            control={
              <ToggleSwitch
                checked={settings.notificationsEnabled}
                onChange={(val) => updateSettings('notificationsEnabled', val)}
                label={t('Notifications discrètes')}
              />
            }
          />
        </div>
      </section>

      {/* Compression */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          {t('Compression')}
        </h2>

        <div>
          <SettingRow
            title={t('Format par défaut')}
            description={t('Présélectionné automatiquement lors de l’ajout de fichiers sur l’Accueil.')}
            control={
              <select
                value={settings.defaultFormat}
                onChange={(e) =>
                  updateSettings('defaultFormat', e.target.value as AppSettings['defaultFormat'])
                }
                aria-label={t('Format par défaut')}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] font-mono text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {FORMAT_DEFINITIONS.filter((f) => f.canCreate).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            }
          />

          <SettingRow
            title={t('Niveau de compression par défaut')}
            description={t('Équilibré reste recommandé pour la majorité des archives.')}
            control={
              <select
                value={settings.defaultLevel}
                onChange={(e) =>
                  updateSettings('defaultLevel', e.target.value as AppSettings['defaultLevel'])
                }
                aria-label={t('Niveau de compression par défaut')}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {COMPRESSION_LEVELS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            }
          />

          <SettingRow
            title={t('Conserver l’arborescence des dossiers')}
            description={t('Maintient exactement les sous-dossiers d’origine à l’intérieur de l’archive.')}
            control={
              <ToggleSwitch
                checked={settings.preserveStructure}
                onChange={(val) => updateSettings('preserveStructure', val)}
                label={t('Conserver l’arborescence')}
              />
            }
          />

          <SettingRow
            title={t('Inclure les fichiers cachés et dossiers techniques')}
            description={t('Aucun filtrage automatique sur .git, node_modules, vendor, .config, build ou dist.')}
            control={
              <ToggleSwitch
                checked={settings.includeHiddenFiles}
                onChange={(val) => updateSettings('includeHiddenFiles', val)}
                label={t('Inclure les fichiers cachés')}
              />
            }
          />
        </div>
      </section>

      {/* Gestion des ressources */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          {t('Gestion des ressources')}
        </h2>

        <div>
          <SettingRow
            title={t('Opérations simultanées maximales')}
            description={t('Les suivantes attendent dans la file. Une valeur élevée augmente l’usage de la mémoire et du processeur.')}
            control={
              <select
                value={settings.maxConcurrentJobs}
                onChange={(e) =>
                  updateSettings('maxConcurrentJobs', Number(e.target.value))
                }
                aria-label={t('Opérations simultanées maximales')}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {CONCURRENCY_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {t(n > 1 ? '{0} opérations' : '{0} opération', n)}
                  </option>
                ))}
              </select>
            }
          />

          <SettingRow
            title={t('Traitements parallèles (multi-cœurs)')}
            description={t('Autorise plusieurs threads pour TAR.ZST, au prix d’une consommation de mémoire plus élevée.')}
            control={
              <ToggleSwitch
                checked={settings.parallelProcessing}
                onChange={(val) => updateSettings('parallelProcessing', val)}
                label={t('Traitements parallèles')}
              />
            }
          />

          <div className="py-4 border-b border-slate-100 dark:border-[#1F2733] space-y-2">
            <DestinationPicker
              label={t('Répertoire temporaire dédié')}
              value={settings.tempDirectoryPath}
              onChange={(val) => updateSettings('tempDirectoryPath', val)}
              commitOnBlur
              suggestions={false}
            />
            <p className="text-[12.5px] text-slate-500 dark:text-[#768396] leading-relaxed">
              {t('Suivi des opérations en cours. Les données partielles restent, sous un nom caché, dans la destination choisie, puis sont publiées après vérification : une archive incomplète n’est jamais présentée comme terminée.')}
            </p>
          </div>

          <SettingRow
            title={t('Nettoyer les fichiers temporaires à la fermeture')}
            description={t('Supprime uniquement les artefacts de travail interrompus, jamais les fichiers sources.')}
            control={
              <ToggleSwitch
                checked={settings.autoCleanTempOnExit}
                onChange={(val) => updateSettings('autoCleanTempOnExit', val)}
                label={t('Nettoyer les fichiers temporaires')}
              />
            }
          />

          <div className="py-4 space-y-3">
            <div>
              <p className="text-[13.5px] font-medium text-slate-900 dark:text-[#E6ECF2]">
                {t('Limites de sécurité à l’ouverture d’une archive')}
              </p>
              <p className="mt-0.5 text-[12.5px] text-slate-500 dark:text-[#768396] leading-snug">
                {t('Une archive qui dépasse l’un de ces seuils est refusée. Ils protègent contre les archives piégées et ne peuvent pas être désactivés.')}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {LIMIT_FIELDS.map((field) => (
                <LimitField
                  key={field.key}
                  field={field}
                  value={settings.securityLimits[field.key]}
                  onCommit={(value) =>
                    updateSettings('securityLimits', { ...settings.securityLimits, [field.key]: value })
                  }
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      <LicenceSection />

      {/* Confidentialité et sécurité des données */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          {t('Confidentialité et maintenance')}
        </h2>

        <div>
          <SettingRow
            title={t('Fonctionnement strictement local')}
            description={t('Aucun compte utilisateur, aucune télémétrie et aucun transfert de fichier vers Internet.')}
            control={
              <span className="text-[12.5px] font-medium text-emerald-700 dark:text-emerald-400">
                {t('100 % local')}
              </span>
            }
          />

          <SettingRow
            title={t('Protection des fichiers originaux')}
            description={t('Project Archive ne supprime jamais automatiquement vos fichiers ou dossiers sources après compression.')}
            control={
              <span className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                {t('Garanti')}
              </span>
            }
          />

          <SettingRow
            title={t('Nettoyage du cache temporaire')}
            description={t('Supprime les fichiers de travail abandonnés que Project Archive reconnaît comme les siens.')}
            control={
              <button
                type="button"
                onClick={cleanTemporaryFiles}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#0D1117] text-[12.5px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
              >
                {t('Vérifier et nettoyer')}
              </button>
            }
          />

          <SettingRow
            title={t('Historique local')}
            description={t('{0} entrée(s) enregistrée(s) localement. La suppression n’affecte jamais les fichiers sur le disque.', history.length)}
            control={
              confirmClearHistory ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      clearHistory();
                      setConfirmClearHistory(false);
                    }}
                    className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[12.5px] font-medium cursor-pointer"
                  >
                    {t('Confirmer')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(false)}
                    className="px-2.5 py-1.5 rounded-md text-[12.5px] text-slate-600 dark:text-[#9BA7B8] hover:underline cursor-pointer"
                  >
                    {t('Annuler')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={history.length === 0}
                  onClick={() => setConfirmClearHistory(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] text-[12.5px] font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('Effacer l’historique')}</span>
                </button>
              )
            }
          />

          <SettingRow
            title={t('Niveau du journal local')}
            description={t('Le journal reste sur cette machine, sans contenu de fichier, chemin complet ni mot de passe.')}
            control={
              <select
                value={settings.logLevel}
                onChange={(e) => updateSettings('logLevel', e.target.value as AppSettings['logLevel'])}
                aria-label={t('Niveau du journal local')}
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                <option value="error">{t('Erreurs uniquement')}</option>
                <option value="info">{t('Normal')}</option>
                <option value="debug">{t('Détaillé')}</option>
              </select>
            }
          />

          {appInfo && (
            <div className="py-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13.5px] font-medium text-slate-900 dark:text-[#E6ECF2]">
                  {t('Version et diagnostic local')}
                </p>
                <button
                  type="button"
                  onClick={() => copyDiagnostic(appInfo)}
                  className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#0D1117] text-[12.5px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t('Copier le diagnostic')}
                </button>
              </div>
              <pre className="whitespace-pre-wrap break-words text-[12px] font-mono text-slate-600 dark:text-[#9BA7B8]">
                {diagnosticText(appInfo)}
              </pre>
              <dl className="space-y-1 text-[12px] text-slate-500 dark:text-[#768396]">
                <dt>{t('Journaux')}</dt>
                <dd>
                  <CopyablePath path={appInfo.logDirectory} />
                </dd>
                <dt>{t('Données')}</dt>
                <dd>
                  <CopyablePath path={appInfo.dataDirectory} />
                </dd>
              </dl>
            </div>
          )}
        </div>
      </section>

      <div className="flex justify-end pb-4">
        <button
          type="button"
          onClick={resetSettings}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{t('Réinitialiser les paramètres par défaut')}</span>
        </button>
      </div>
    </div>
  );
}
