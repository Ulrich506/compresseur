/** Couverture des traductions : aucun texte français ne doit échapper aux catalogues. */
import { globSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { isKnownMessage, languageFor, setLanguage, t, translateMessage } from '../../shared/i18n';
import { MESSAGES } from '../../shared/locales/messages';
import { UI } from '../../shared/locales/ui';
import { formatBytes, formatDateTime, computeCompressionDelta } from '../../src/utils/formatters';

afterEach(() => setLanguage('fr'));

const placeholders = (text: string) => (text.match(/\{#?\d\}/g) ?? []).sort();

/** Fragments de code Rust qui ne sont jamais montrés à l'utilisateur. */
const INTERNAL = [
  /^message ignoré/, /^stockage : /, /^panique interne/, /^usage : /, /^traité plus haut$/, /^entrée courante$/, /^pas du json$/, /^vérification$/,
];

function rustMessages(): string[] {
  return globSync('crates/*/src/**/*.rs').flatMap((file) => {
    const code = readFileSync(file, 'utf8').split('#[cfg(test)]')[0].replace(/^\s*\/\/.*$/gm, '').replaceAll("'\"'", '').replace(/\.expect\("[^"]*"\)/g, '');
    return [...code.matchAll(/"((?:[^"\\]|\\.)*)"/gs)]
      .map((match) => match[1].replace(/\\\n\s*/g, '').replaceAll('\\\\', '\\').replaceAll('\\"', '"'))
      .filter((text) => /[à-ÿÀ-Ý«]|[a-z]{2,} [a-z]{2,}/i.test(text))
      .filter((text) => !/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|PRAGMA|BEGIN)\b/.test(text))
      .filter((text) => !INTERNAL.some((pattern) => pattern.test(text)))
      // Chaque valeur insérée est remplacée par un exemple.
      .map((text) => text.replace(/\{[^{}]*\}/g, '7'));
  });
}

describe('traductions', () => {
  it('conserve les emplacements des valeurs dans chaque langue', () => {
    for (const [key, texts] of Object.entries({ ...UI, ...MESSAGES })) {
      for (const text of texts) {
        expect(placeholders(text), key).toEqual(placeholders(key));
        expect(text.trim(), key).not.toBe('');
      }
    }
  });

  it('ne laisse pas de ponctuation ni de texte français en anglais', () => {
    for (const [key, [en]] of Object.entries({ ...UI, ...MESSAGES })) {
      if (key.startsWith('Caractères interdits')) continue;
      expect(en, key).not.toMatch(/[àâçèêëîïôûùœ’«»]|\S [:?!;]/i);
    }
  });

  it('connaît tous les messages du moteur Rust', () => {
    const messages = rustMessages();
    expect(messages.length).toBeGreaterThan(100);
    expect([...new Set(messages.filter((text) => !isKnownMessage(text)))]).toEqual([]);
  });

  it('connaît tous les messages du processus principal', () => {
    const unknown = [...globSync('electron/main/**/*.ts'), 'shared/contracts.ts'].flatMap((file) => {
      const code = readFileSync(file, 'utf8');
      return [...code.matchAll(/(?:AppError\(\s*'[A-Z_]+',|message:|crash\(|return)\s*(['`])((?:(?!\1)[^\\]|\\.)*)\1/gs)]
        .map((match) => match[2].replace(/\$\{[^}]*\}/g, '7').replaceAll('\\\\', '\\').replaceAll("\\'", "'"))
        .filter((text) => / /.test(text) && !isKnownMessage(text))
        .map((text) => `${file} : ${text}`);
    });
    expect(unknown).toEqual([]);
  });

  it('traduit messages, valeurs et fragments imbriqués', () => {
    const partial =
      "Extraction partielle : 3 fichier(s) publiés, 2 non extraits. Cause : Écriture d'un fichier extrait : espace disque insuffisant.";
    expect(translateMessage(partial)).toBe(partial);
    setLanguage('en');
    expect(translateMessage(partial)).toBe(
      'Partial extraction: 3 file(s) published, 2 not extracted. Cause: Writing an extracted file: not enough disk space.'
    );
    expect(translateMessage('« été $& {0}.txt » n’existe plus.')).toBe('“été $& {0}.txt” no longer exists.');
    expect(t('Retirer {0}', '$& {1}')).toBe('Remove $& {1}');
    expect(translateMessage('texte inconnu')).toBe('texte inconnu');
    setLanguage('mg');
    expect(translateMessage('Lecture de l\'archive : permission refusée.')).toBe('Famakiana ny arisiva: tsy nahazoana alalana.');
    expect(t('Fermer')).toBe('Hidio');
  });

  it('adapte unités, nombres et dates', () => {
    const date = new Date(2026, 4, 3, 9, 5).toISOString();
    expect([formatBytes(1536), computeCompressionDelta(100, 55)]).toEqual(['1,5 Ko', '-45,0 %']);
    setLanguage('en');
    expect([formatBytes(1536), computeCompressionDelta(100, 55), formatDateTime(date)]).toEqual(['1.5 KB', '-45.0%', '03 May 2026, 09:05']);
    setLanguage('mg');
    expect([formatBytes(1536), formatDateTime(date)]).toEqual(['1.5 Ko', '03 Mey 2026 09:05']);
  });

  it('choisit la langue du système, sinon le français', () => {
    expect(languageFor(['mg-MG', 'fr-FR'])).toBe('mg');
    expect(languageFor(['de-DE', 'en_US.UTF-8'])).toBe('en');
    expect(languageFor(['de'])).toBe('fr');
    expect(languageFor([])).toBe('fr');
  });
});
