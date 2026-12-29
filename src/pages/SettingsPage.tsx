/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Moon, RotateCcw, Sun, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DestinationPicker } from '../components/DestinationPicker';
import { COMPRESSION_LEVELS, FORMAT_DEFINITIONS } from '../data/demoData';
import { useArchive } from '../hooks/useArchive';
import {
  AfterOperationBehavior,
  AppLanguage,
  ArchiveFormat,
  CompressionLevel,
} from '../types/archive';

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

export function SettingsPage() {
  const {
    settings,
    updateSettings,
    resetSettings,
    clearHistory,
    history,
  } = useArchive();

  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  return (
    <div className="space-y-6 max-w-[920px]">
      {/* Général */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          Général
        </h2>

        <div>
          <SettingRow
            title="Langue de l’interface"
            description="Choisissez la langue préférée de l'interface."
            control={
              <select
                value={settings.language}
                onChange={(e) => updateSettings('language', e.target.value as AppLanguage)}
                aria-label="Langue"
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                <option value="fr">Français</option>
                <option value="en">English</option>
                <option value="es">Español</option>
                <option value="de">Deutsch</option>
                <option value="it">Italiano</option>
                <option value="pt">Português</option>
                <option value="zh">中文 (Mandarin)</option>
                <option value="ja">日本語</option>
                <option value="ar">العربية</option>
                <option value="ru">Русский</option>
              </select>
            }
          />

          <SettingRow
            title="Apparence"
            description="Deux palettes dédiées, pensées pour un usage desktop prolongé."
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
                  <span>Clair</span>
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
                  <span>Sombre</span>
                </button>
              </div>
            }
          />

          <div className="py-4 border-b border-slate-100 dark:border-[#1F2733]">
            <DestinationPicker
              label="Dossier de destination par défaut"
              value={settings.defaultDestination}
              onChange={(val) => updateSettings('defaultDestination', val)}
            />
          </div>

          <SettingRow
            title="Comportement après le lancement"
            description="Choisissez si l’application reste sur l’Accueil ou bascule vers Opérations."
            control={
              <select
                value={settings.afterOperation}
                onChange={(e) =>
                  updateSettings('afterOperation', e.target.value as AfterOperationBehavior)
                }
                aria-label="Comportement après lancement"
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                <option value="stay">Rester sur l’Accueil</option>
                <option value="open_operations">Ouvrir la vue Opérations</option>
                <option value="open_destination">
                  Ouvrir le dossier à la fin
                </option>
              </select>
            }
          />

          <SettingRow
            title="Notifications discrètes"
            description="Affiche les confirmations de lancement, fin ou annulation d’opération."
            control={
              <ToggleSwitch
                checked={settings.notificationsEnabled}
                onChange={(val) => updateSettings('notificationsEnabled', val)}
                label="Notifications discrètes"
              />
            }
          />
        </div>
      </section>

      {/* Compression */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          Compression
        </h2>

        <div>
          <SettingRow
            title="Format par défaut"
            description="Présélectionné automatiquement lors de l’ajout de fichiers sur l’Accueil."
            control={
              <select
                value={settings.defaultFormat}
                onChange={(e) =>
                  updateSettings('defaultFormat', e.target.value as ArchiveFormat)
                }
                aria-label="Format par défaut"
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] font-mono text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {FORMAT_DEFINITIONS.filter((f) => f.supported).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            }
          />

          <SettingRow
            title="Niveau de compression par défaut"
            description="Équilibré reste recommandé pour la majorité des archives."
            control={
              <select
                value={settings.defaultLevel}
                onChange={(e) =>
                  updateSettings('defaultLevel', e.target.value as CompressionLevel)
                }
                aria-label="Niveau de compression par défaut"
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
            title="Conserver l’arborescence des dossiers"
            description="Maintient exactement les sous-dossiers d’origine à l’intérieur de l’archive."
            control={
              <ToggleSwitch
                checked={settings.preserveStructure}
                onChange={(val) => updateSettings('preserveStructure', val)}
                label="Conserver l’arborescence"
              />
            }
          />

          <SettingRow
            title="Inclure les fichiers cachés et dossiers techniques"
            description="Aucun filtrage automatique sur .git, node_modules, vendor, .config, build ou dist."
            control={
              <ToggleSwitch
                checked={settings.includeHiddenFiles}
                onChange={(val) => updateSettings('includeHiddenFiles', val)}
                label="Inclure les fichiers cachés"
              />
            }
          />
        </div>
      </section>

      {/* Gestion des ressources */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          Gestion des ressources
        </h2>

        <div>
          <SettingRow
            title="Opérations simultanées maximales"
            description="Limite le nombre de tâches exécutées en parallèle (appliquée par le moteur selon support)."
            control={
              <select
                value={settings.maxConcurrentJobs}
                onChange={(e) =>
                  updateSettings('maxConcurrentJobs', Number(e.target.value))
                }
                aria-label="Opérations simultanées maximales"
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {[1, 2, 3, 4, 6, 8, 10, 12, 15, 16, 18, 20]
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} opération{n > 1 ? 's' : ''}
                    </option>
                  ))}
              </select>
            }
          />

          <SettingRow
            title="Traitements parallèles (multi-cœurs)"
            description="Autorise l’usage de plusieurs threads pour les formats compatibles (ex. Zstandard)."
            control={
              <ToggleSwitch
                checked={settings.parallelProcessing}
                onChange={(val) => updateSettings('parallelProcessing', val)}
                label="Traitements parallèles"
              />
            }
          />

          <div className="py-4 border-b border-slate-100 dark:border-[#1F2733] space-y-2">
            <p className="text-[13.5px] font-medium text-slate-900 dark:text-[#E6ECF2]">
              Répertoire temporaire dédié
            </p>
            <p className="text-[12.5px] text-slate-500 dark:text-[#768396] leading-relaxed">
              Les fichiers de travail doivent être écrits dans un répertoire temporaire isolé avant
              publication finale. Les résultats incomplets ne doivent pas être présentés comme terminés.
            </p>
            <input
              type="text"
              value={settings.tempDirectoryPath}
              onChange={(e) => updateSettings('tempDirectoryPath', e.target.value)}
              aria-label="Chemin du répertoire temporaire"
              className="w-full px-3 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#0D1117] text-[12.5px] font-mono text-slate-800 dark:text-[#C5CFDC] focus:outline-none focus:border-blue-500"
            />
          </div>

          <SettingRow
            title="Nettoyer les fichiers temporaires à la fermeture"
            description="Supprime uniquement les artefacts de travail interrompus, jamais les fichiers sources."
            control={
              <div className="flex items-center gap-2">
                <ToggleSwitch
                  checked={settings.autoCleanTempOnExit}
                  onChange={(val) => updateSettings('autoCleanTempOnExit', val)}
                  label=""
                />
                <button
                  type="button"
                  onClick={() => updateSettings('autoCleanTempOnExit', true)}
                  className="px-2 py-1 rounded text-[11px] font-medium text-slate-500 dark:text-[#768396] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
                  title="Nettoyer maintenant"
                >
                  Nettoyer
                </button>
              </div>
            }
          />
        </div>
      </section>

      {/* Confidentialité et sécurité des données */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          Confidentialité et maintenance
        </h2>

        <div>
          <SettingRow
            title="Fonctionnement strictement local"
            description="Aucun compte utilisateur, aucune télémétrie et aucun transfert de fichier vers Internet."
            control={
              <span className="text-[12.5px] font-medium text-emerald-700 dark:text-emerald-400">
                100 % local
              </span>
            }
          />

          <SettingRow
            title="Protection des fichiers originaux"
            description="Project Archive ne supprime jamais automatiquement vos fichiers ou dossiers sources après compression."
            control={
              <span className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                Garanti
              </span>
            }
          />

          <SettingRow
            title="Nettoyage du cache temporaire"
            description="Vérifie et purge les fichiers de travail temporaires abandonnés."
            control={
              <button
                type="button"
                disabled
                className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#0D1117] text-[12.5px] font-medium text-slate-400 dark:text-[#768396] cursor-not-allowed whitespace-nowrap"
              >
                </button>
            }
          />

          <SettingRow
            title="Historique local"
            description={`${history.length} entrée(s) enregistrée(s) localement. La suppression n’affecte jamais les fichiers sur le disque.`}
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
                    Confirmer
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(false)}
                    className="px-2.5 py-1.5 rounded-md text-[12.5px] text-slate-600 dark:text-[#9BA7B8] hover:underline cursor-pointer"
                  >
                    Annuler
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
                  <span>Effacer l’historique</span>
                </button>
              )
            }
          />
        </div>
      </section>

      {/* Paramètres avancés */}
      <section className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
          Paramètres avancés
        </h2>
        <div>
          <SettingRow
            title="Emplacement des fichiers temporaires"
            description="Gère le répertoire où les fichiers de travail sont stockés temporairement avant publication."
            control={
              <div className="flex items-center gap-2">
                <ToggleSwitch
                  checked={settings.autoCleanTempOnExit}
                  onChange={(val) => updateSettings('autoCleanTempOnExit', val)}
                  label=""
                />
                <button
                  type="button"
                  onClick={() => updateSettings('autoCleanTempOnExit', true)}
                  className="px-2 py-1 rounded text-[11px] font-medium text-slate-500 dark:text-[#768396] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
                  title="Nettoyer maintenant"
                >
                  Nettoyer
                </button>
              </div>
            }
          />
          <SettingRow
            title="Conserver les journaux d'opérations"
            description="Conserve un historique local des opérations passées sans impact sur les fichiers du disque."
            control={
              <ToggleSwitch
                checked={settings.preserveStructure}
                onChange={(val) => updateSettings('preserveStructure', val)}
                label="Conserver l'arborescence"
              />
            }
          />
          <SettingRow
            title="Protection des fichiers originaux"
            description="Project Archive ne supprime jamais automatiquement vos fichiers ou dossiers sources après compression."
            control={
              <span className="text-[12.5px] font-medium text-emerald-700 dark:text-emerald-400">
                100 % local
              </span>
            }
          />
        </div>
      </section>

      <div className="flex justify-end pb-4">
        <button
          type="button"
          onClick={resetSettings}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Réinitialiser les paramètres par défaut</span>
        </button>
      </div>
    </div>
  );
}
