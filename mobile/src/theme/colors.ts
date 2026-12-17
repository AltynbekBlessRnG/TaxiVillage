import { Appearance } from 'react-native';

// Iris is shared by taxi, food and courier actions. Warnings, destructive
// actions and online status keep their semantic colours in both themes.
const dark = {
  bg: '#101113',
  surfaceSunken: '#131416',
  surface: '#18191B',
  surfaceElevated: '#202125',
  surfaceRaised: '#242629',
  surfacePressed: '#33353A',
  surfaceInverse: '#BDB4E4',

  sheet: '#18191B',
  sheetCard: '#242629',
  sheetRaised: '#303238',
  sheetBorder: '#323437',
  sheetEdge: '#383A40',
  sheetGrabber: '#51545A',
  sheetTextSecondary: '#B1B4BA',

  border: '#323437',
  borderStrong: '#464950',

  text: '#F1F2F4',
  textMuted: '#D3D5D9',
  textSecondary: '#ACAFB5',
  textTertiary: '#9EA2AA',
  textInverse: '#11161C',
  white: '#FFFFFF',

  accent: '#BDB4E4',
  accentStrong: '#AFA4DB',
  accentText: '#CEC5F3',
  accentTextSoft: '#E0DDF5',
  accentSurface: '#302F3B',
  accentBorder: '#645B85',
  onAccent: '#11161C',

  info: '#BDB4E4',
  infoStrong: '#66568F',
  infoBorder: '#6B6291',
  infoText: '#C9BFF1',
  infoTextSoft: '#E7E3FA',

  food: '#BDB4E4',
  foodStrong: '#A99BCD',
  foodText: '#CEC5F3',
  foodTextSoft: '#E0DDF5',
  foodSurface: '#302F3B',
  foodBorder: '#645B85',
  onFood: '#11161C',

  warning: '#D6B594',
  warningText: '#E3C4A4',
  warningSurface: '#3F3126',

  success: '#A6C6B3',
  successBright: '#93BCA2',
  successText: '#B7D7C1',
  successSurface: '#20312B',
  successBorder: '#415D50',
  onSuccess: '#11221A',

  danger: '#DB7984',
  dangerStrong: '#AC3C51',
  dangerText: '#F2AFB6',
  dangerTextStrong: '#EF929D',
  dangerDeep: '#96354A',
  dangerSurface: '#391F27',
  dangerBorder: '#773E50',
  dangerFill: '#552735',

  womenText: '#E7AFCF',
  highlight: '#D8B997',
  shadow: '#000000',
};

const light: Palette = {
  bg: '#E3E4E6',
  surfaceSunken: '#EDEFF2',
  surface: '#FCFCFD',
  surfaceElevated: '#FFFFFF',
  surfaceRaised: '#EDEFF2',
  surfacePressed: '#DCDFE6',
  surfaceInverse: '#5C4C85',

  sheet: '#FCFCFD',
  sheetCard: '#EDEFF2',
  sheetRaised: '#E3E5EB',
  sheetBorder: '#D9DADB',
  sheetEdge: '#D0D3DB',
  sheetGrabber: '#B7BBC2',
  sheetTextSecondary: '#535860',

  border: '#D9DADB',
  borderStrong: '#C8CBD1',

  text: '#1D2025',
  textMuted: '#393D43',
  textSecondary: '#585D64',
  textTertiary: '#5A5F68',
  textInverse: '#FFFFFF',
  white: '#FFFFFF',

  accent: '#5C4C85',
  accentStrong: '#504075',
  accentText: '#584581',
  accentTextSoft: '#423461',
  accentSurface: '#EBE7F6',
  accentBorder: '#B9AED7',
  onAccent: '#FFFFFF',

  info: '#5C4C85',
  infoStrong: '#55467D',
  infoBorder: '#B7ADCC',
  infoText: '#584581',
  infoTextSoft: '#423461',

  food: '#5C4C85',
  foodStrong: '#5B4A81',
  foodText: '#584581',
  foodTextSoft: '#423461',
  foodSurface: '#EBE7F6',
  foodBorder: '#B9AED7',
  onFood: '#FFFFFF',

  warning: '#89522D',
  warningText: '#774726',
  warningSurface: '#F6EADF',

  success: '#356348',
  successBright: '#356348',
  successText: '#306046',
  successSurface: '#DCEEE3',
  successBorder: '#9FBDAA',
  onSuccess: '#FFFFFF',

  danger: '#AD3E51',
  dangerStrong: '#A7394C',
  dangerText: '#962D41',
  dangerTextStrong: '#902C40',
  dangerDeep: '#97354A',
  dangerSurface: '#FBE9EC',
  dangerBorder: '#E7B4BE',
  dangerFill: '#F6DDE2',

  womenText: '#843962',
  highlight: '#875731',
  shadow: '#000000',
};

export type ColorScheme = 'light' | 'dark';
export type ThemePreference = 'system' | ColorScheme;
export type Palette = { [K in keyof typeof dark]: string };
export type ColorToken = keyof Palette;

const palettes: Record<ColorScheme, Palette> = { dark, light };

let scheme: ColorScheme = Appearance.getColorScheme() === 'light' ? 'light' : 'dark';
let version = 0;
const listeners = new Set<() => void>();

/**
 * The live palette. Read it at render time (or inside themed()) and it is
 * always the current theme's; it is one object, updated in place.
 */
export const colors: Palette = { ...palettes[scheme] };

export const currentScheme = () => scheme;

/** Switches every colour at once; screens re-render through App. */
export function applyScheme(next: ColorScheme) {
  if (next === scheme) return;
  scheme = next;
  Object.assign(colors, palettes[next]);
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Rebuilds every themed() value on next use; the language switch uses it too. */
export function invalidateThemed() {
  version += 1;
}

export function subscribeScheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Module-level styles that follow the theme: built on first use and rebuilt
 * after a switch. `themed(() => StyleSheet.create({...}))` reads exactly
 * like the plain StyleSheet it wraps.
 */
export function themed<T extends object>(build: () => T): T {
  let cache: T | null = null;
  let builtAt = -1;
  const current = (): T => {
    if (builtAt !== version || !cache) {
      cache = build();
      builtAt = version;
    }
    return cache;
  };
  return new Proxy({} as T, {
    get: (_target, key) => (current() as any)[key],
    has: (_target, key) => key in current(),
    ownKeys: () => Reflect.ownKeys(current()),
    getOwnPropertyDescriptor: (_target, key) => {
      const descriptor = Object.getOwnPropertyDescriptor(current(), key);
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
  });
}

/** themed() for a list: a real array underneath, so Array.isArray and FlatList work. */
export function themedList<T extends readonly unknown[]>(build: () => T): T {
  let cache: T | null = null;
  let builtAt = -1;
  const current = (): T => {
    if (builtAt !== version || !cache) {
      cache = build();
      builtAt = version;
    }
    return cache;
  };
  return new Proxy([] as unknown as T, {
    get: (_target, key) => {
      const list = current() as any;
      const value = list[key];
      return typeof value === 'function' ? value.bind(list) : value;
    },
    has: (_target, key) => key in current(),
    ownKeys: () => Reflect.ownKeys(current()),
    getOwnPropertyDescriptor: (_target, key) => {
      const descriptor = Object.getOwnPropertyDescriptor(current(), key);
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
  });
}
