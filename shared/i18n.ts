/**
 * Traduction de l'interface et des dialogues. Le français est la langue de
 * référence : chaque texte français sert de clé dans `locales/`.
 */
import { MESSAGES } from './locales/messages';
import { UI } from './locales/ui';

export const LANGUAGES = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
  { id: 'mg', label: 'Malagasy' },
] as const;

export type Language = (typeof LANGUAGES)[number]['id'];
export type TextKey = keyof typeof UI;
type Value = string | number | false | null | undefined;

export const DEFAULT_LANGUAGE: Language = 'fr';

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some(({ id }) => id === value);
}

/** Première langue du système que l'application connaît ; le français sinon. */
export function languageFor(preferred: readonly string[]): Language {
  return preferred.map((tag) => tag.toLowerCase().split(/[-_.]/)[0]).find(isLanguage) ?? DEFAULT_LANGUAGE;
}

let current: Language = DEFAULT_LANGUAGE;

export function setLanguage(language: Language): void {
  current = language;
}

export function currentLanguage(): Language {
  return current;
}

const pick = (key: string, entry: readonly [string, string]) => (current === 'fr' ? key : entry[current === 'en' ? 0 : 1]);

export function t(key: TextKey, ...values: Value[]): string {
  return pick(key, UI[key]).replace(/\{(\d)\}/g, (_match, index) => {
    const value = values[Number(index)];
    return value === false || value == null ? '' : String(value);
  });
}

/** Messages à valeurs variables, reconnus par leur forme ; les plus précis d'abord. */
const PATTERNS = Object.keys(MESSAGES)
  .filter((key) => /\{#?\d\}/.test(key))
  .sort((a, b) => b.replace(/\{#?\d\}/g, '').length - a.replace(/\{#?\d\}/g, '').length)
  .map((key) => ({
    key,
    expression: new RegExp(
      `^${key.split(/\{#?\d\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)')}$`
    ),
  }));

export function isKnownMessage(message: string): boolean {
  return Object.hasOwn(MESSAGES, message) || PATTERNS.some(({ expression }) => expression.test(message));
}

/** Traduit un message du moteur ou du processus principal ; inconnu, il est rendu tel quel. */
export function translateMessage(message: string): string {
  if (current === 'fr') return message;
  if (Object.hasOwn(MESSAGES, message)) return pick(message, MESSAGES[message]);
  for (const { key, expression } of PATTERNS) {
    const found = expression.exec(message);
    if (!found) continue;
    return pick(key, MESSAGES[key]).replace(/\{(#?)(\d)\}/g, (_match, nested, index) => {
      const value = found[Number(index) + 1];
      return nested ? translateMessage(value) : value;
    });
  }
  return message;
}
