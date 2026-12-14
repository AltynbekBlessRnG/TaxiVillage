import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { applyScheme, currentScheme, subscribeScheme, type ColorScheme, type ThemePreference } from './colors';

const KEY = 'zhetysu.theme';

// Dark until the person picks something else in the profile.
let preference: ThemePreference = 'dark';
const preferenceListeners = new Set<() => void>();

const systemScheme = (): ColorScheme => (Appearance.getColorScheme() === 'light' ? 'light' : 'dark');
const resolve = (pref: ThemePreference): ColorScheme => (pref === 'system' ? systemScheme() : pref);

/** Read once at start, before the first screen draws, so nothing flashes. */
export async function loadThemePreference() {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      preference = saved;
    }
  } catch {
    // No storage: stay dark.
  }
  applyScheme(resolve(preference));
}

export async function setThemePreference(next: ThemePreference) {
  preference = next;
  preferenceListeners.forEach((listener) => listener());
  applyScheme(resolve(next));
  await AsyncStorage.setItem(KEY, next).catch(() => null);
}

// The phone switching between day and night counts only while the person
// left the choice to it.
Appearance.addChangeListener(() => {
  if (preference === 'system') {
    applyScheme(systemScheme());
  }
});

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(
    (listener) => {
      preferenceListeners.add(listener);
      return () => preferenceListeners.delete(listener);
    },
    () => preference,
  );
}

export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribeScheme, currentScheme);
}
