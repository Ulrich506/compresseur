/** Licence installée sur ce poste. L'état vient du processus principal, seul à vérifier la signature. */
import { useEffect, useState } from 'react';
import { t, type TextKey } from '../../shared/i18n';
import type { Feature, LicenceInfo, LicenceStatus, LicenceType } from '../../shared/licensing';
import { useArchive } from '../hooks/useArchive';
import { errorMessage } from '../services/archiveService';
import { formatDateTime } from '../utils/formatters';

const TYPE_LABELS: Record<LicenceType, TextKey> = {
  demo: 'Licence de démonstration',
  temporary: 'Licence temporaire',
  permanent: 'Licence permanente',
};

const STATUS_LABELS: Record<LicenceStatus, TextKey> = {
  none: 'Version gratuite',
  valid: 'Active',
  expired: 'Expirée',
  revoked: 'Révoquée',
  incompatible: 'Ne couvre pas cette version',
  not_yet_valid: 'Pas encore valable : vérifiez la date de l’ordinateur',
  invalid: 'Fichier de licence illisible ou modifié',
};

const FEATURE_LABELS: Record<Feature, TextKey> = {
  'create-7z': 'création 7Z',
  encryption: 'chiffrement par mot de passe',
  multipart: 'archives en plusieurs volumes',
};

const BUTTON =
  'px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#0D1117] text-[12.5px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap';

export function LicenceSection() {
  const { service, notify, appInfo } = useArchive();
  const [licence, setLicence] = useState<LicenceInfo | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);

  useEffect(() => {
    service.getLicence().then(setLicence, () => {});
  }, [service]);

  if (!licence) return null;
  const names = (features: Feature[]) => features.map((feature) => t(FEATURE_LABELS[feature])).join(', ');
  const installed = licence.status !== 'none';

  const install = () =>
    service.importLicence().then(
      (next) => {
        if (!next) return;
        setLicence(next);
        notify({ title: t('Licence installée'), tone: 'success' });
      },
      (error) => notify({ title: t('Licence refusée'), description: errorMessage(error), tone: 'error' })
    );
  const remove = () =>
    service.removeLicence().then(
      (next) => {
        setLicence(next);
        setConfirmRemoval(false);
      },
      (error) => notify({ title: t('Licence non retirée'), description: errorMessage(error), tone: 'error' })
    );

  return (
    <section
      aria-labelledby="licence-title"
      className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4"
    >
      <h2 id="licence-title" className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2] pb-2 border-b border-slate-100 dark:border-[#1F2733]">
        {t('Licence')}
      </h2>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4">
        <div className="min-w-0 space-y-1 text-[12.5px] text-slate-500 dark:text-[#768396] leading-snug">
          <p className="text-[13.5px] font-medium text-slate-900 dark:text-[#E6ECF2]">
            {licence.type ? `${t(TYPE_LABELS[licence.type])} · ` : ''}
            {t(STATUS_LABELS[licence.status])}
          </p>
          {licence.id && <p className="font-mono break-all">{licence.id}</p>}
          {licence.expiresMs !== null && <p>{t('Valable jusqu’au {0}', formatDateTime(new Date(licence.expiresMs).toISOString()))}</p>}
          <p>
            {licence.paidFeatures.length === 0
              ? t('Toutes les fonctions sont incluses gratuitement.')
              : licence.status === 'valid'
                ? t('Fonctions ouvertes : {0}.', names(licence.unlockedFeatures) || t('aucune'))
                : t('Fonctions soumises à licence : {0}. L’ouverture et l’extraction restent toujours gratuites.', names(licence.paidFeatures))}
          </p>
          {appInfo?.onlineLicenceCheck && installed && (
            <p>{t('La liste des licences révoquées est téléchargée une fois par jour, sans rien transmettre sur vous.')}</p>
          )}
        </div>
        {licence.available && (
          <div className="flex shrink-0 items-center gap-2">
            {installed && (
              <button type="button" onClick={() => (confirmRemoval ? remove() : setConfirmRemoval(true))} className={BUTTON}>
                {confirmRemoval ? t('Confirmer') : t('Retirer')}
              </button>
            )}
            <button type="button" onClick={install} className={BUTTON}>
              {t('Installer une licence…')}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
