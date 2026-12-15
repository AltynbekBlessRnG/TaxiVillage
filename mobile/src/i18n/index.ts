import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { invalidateThemed } from '../theme/colors';
import { kk } from './kk';

/**
 * Russian is the source language: every text in the app is written in
 * Russian and passed through t(). In Kazakh mode t() looks the Russian
 * phrase up in kk.ts; anything not translated yet stays Russian rather than
 * showing a key.
 *
 * Placeholders are {0}, {1}... filled from the second argument:
 *   t('Вывести {0} ₸ на карту', [amount])
 */
export type Language = 'ru' | 'kk';

const KEY = 'zhetysu.language';
let language: Language = 'ru';
const listeners = new Set<() => void>();

export function t(phrase: string, params?: Array<string | number | null | undefined>): string {
  const text = language === 'kk' ? kk[phrase] ?? phrase : phrase;
  if (!params) return text;
  return text.replace(/\{(\d+)\}/g, (match, index) => {
    const value = params[Number(index)];
    return value === undefined || value === null ? '' : String(value);
  });
}

export const currentLanguage = () => language;

/** Locale for dates with month names, so Kazakh mode shows Kazakh months. */
export const dateLocale = () => (language === 'kk' ? 'kk-KZ' : 'ru-RU');

export async function loadLanguage() {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved === 'kk' || saved === 'ru') language = saved;
  } catch {
    // Russian by default.
  }
  invalidateThemed();
}

export async function setLanguage(next: Language) {
  if (next === language) return;
  language = next;
  invalidateThemed();
  listeners.forEach((listener) => listener());
  await AsyncStorage.setItem(KEY, next).catch(() => null);
}

export function subscribeLanguage(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLanguage, currentLanguage);
}
