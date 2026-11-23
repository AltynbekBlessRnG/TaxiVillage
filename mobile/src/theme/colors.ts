import { Appearance } from 'react-native';

/**
 * The app's one palette. Screens use these roles, not raw hex, so a colour
 * means the same thing everywhere and can be changed in one place.
 *
 * Two palettes, dark and light, with the same roles; the person picks one
 * in their profile or follows the phone (theme/ThemeRoot.tsx).
 * Contrast is measured against bg, surfaceSunken, surface and surfaceRaised:
 * every text role clears WCAG AA (4.5:1) on all four, and every on* role
 * clears it on the fill it is named for.
 *
 * The map style (components/map/mapStyle.ts) and the food illustrations
 * (components/Food/FoodCoverArt.tsx) keep their own palettes on purpose.
 */
const dark = {
  // Surfaces, darkest to lightest.
  bg: '#09090B',
  surfaceSunken: '#111113',
  surface: '#18181B',
  // A card that must read as lifted off a surface sheet.
  surfaceElevated: '#1C1C1E',
  surfaceRaised: '#27272A',
  surfacePressed: '#3A3A40',
  // Light fill for the primary button; text on it is textInverse.
  surfaceInverse: '#F4F4F5',

  // Sheets that open over the map: dark, but lifted off the black app so the
  // map and the screen behind still read as behind. Cards on a sheet use
  // sheetCard, steppers and avatars sheetRaised.
  sheet: '#17181C',
  sheetCard: '#212329',
  sheetRaised: '#2D2F36',
  sheetBorder: '#2F3138',
  sheetEdge: '#3A3C44',
  sheetGrabber: '#4A4C55',
  // Secondary text on sheet surfaces (6.9:1 on sheetCard).
  sheetTextSecondary: '#A9ABB4',

  // Lines.
  border: '#27272A',
  borderStrong: '#3F3F46',

  // Text, strongest to quietest. textTertiary replaces #71717A, which fell
  // to 3.1–4.1:1 on these surfaces.
  text: '#F4F4F5',
  textMuted: '#D4D4D8',
  textSecondary: '#A1A1AA',
  textTertiary: '#8E8E96',
  textInverse: '#09090B',
  white: '#FFFFFF',

  // Primary accent: actions, links, selected state.
  accent: '#38BDF8',
  accentStrong: '#0EA5E9',
  accentText: '#7DD3FC',
  accentTextSoft: '#E0F2FE',
  accentSurface: '#082F49',
  accentBorder: '#0369A1',
  onAccent: '#04131A',

  // Taxi / pickup blue. infoStrong is the fill for white text (5.2:1);
  // white on info is only 3.7:1.
  info: '#3B82F6',
  infoStrong: '#2563EB',
  infoBorder: '#1D4ED8',
  infoText: '#60A5FA',
  infoTextSoft: '#DBEAFE',

  // Food.
  food: '#FB923C',
  foodStrong: '#F97316',
  foodText: '#FDBA74',
  foodTextSoft: '#FED7AA',
  foodSurface: '#2D160B',
  foodBorder: '#7C2D12',
  // Text and icons on a food (orange) fill.
  onFood: '#1A0E05',

  // Courier and warnings.
  warning: '#F59E0B',
  warningText: '#FCD34D',
  warningSurface: '#3F2B05',

  success: '#10B981',
  successBright: '#22C55E',
  successText: '#86EFAC',
  successSurface: '#143124',
  successBorder: '#14532D',
  onSuccess: '#062117',

  // danger is a fill and a mark; text on dark surfaces uses dangerText.
  danger: '#EF4444',
  dangerStrong: '#DC2626',
  dangerText: '#FCA5A5',
  dangerTextStrong: '#F87171',
  // Fill for a destructive confirm button; text on it is white.
  dangerDeep: '#991B1B',
  dangerSurface: '#2B1114',
  dangerBorder: '#7F1D1D',
  // Fill for a destructive button whose label is dangerText, not white.
  dangerFill: '#7F1D1D',

  // "Только женщины" on intercity trips.
  womenText: '#F9A8D4',

  highlight: '#FACC15',
  shadow: '#000000',
};

/**
 * The light palette: the same roles, measured the same way (every text role
 * clears 4.5:1 on bg, surfaceSunken, surface, surfaceRaised, sheet,
 * sheetCard and sheetRaised; every on* role on its fill). Surfaces are white
 * cards on a cool grey ground, so the sheets over the map still read as
 * panels; the primary button turns dark, the accent a deeper sky blue that
 * white text can sit on.
 */
const light: Palette = {
  bg: '#F2F3F5',
  surfaceSunken: '#E9EBEF',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceRaised: '#EBECF0',
  surfacePressed: '#DCDEE3',
  surfaceInverse: '#18181B',

  sheet: '#FFFFFF',
  sheetCard: '#F3F4F6',
  sheetRaised: '#E6E8EC',
  sheetBorder: '#E3E5E9',
  sheetEdge: '#D6D9DF',
  sheetGrabber: '#C3C6CD',
  sheetTextSecondary: '#555963',

  border: '#E2E3E7',
  borderStrong: '#CFD1D6',

  text: '#16171B',
  textMuted: '#33353C',
  textSecondary: '#4F525B',
  textTertiary: '#62656E',
  textInverse: '#FFFFFF',
  white: '#FFFFFF',

  accent: '#02679F',
  accentStrong: '#025A8B',
  accentText: '#03679F',
  accentTextSoft: '#0B4F78',
  accentSurface: '#E1F1FB',
  accentBorder: '#8CCBEE',
  onAccent: '#FFFFFF',

  info: '#2563EB',
  infoStrong: '#1D4ED8',
  infoBorder: '#93C5FD',
  infoText: '#1D4ED8',
  infoTextSoft: '#1E3A8A',

  food: '#F97316',
  foodStrong: '#EA580C',
  foodText: '#B4410C',
  foodTextSoft: '#8A3410',
  foodSurface: '#FFF1E6',
  foodBorder: '#FDBA74',
  onFood: '#1A0E05',

  warning: '#D97706',
  warningText: '#8A4B05',
  warningSurface: '#FEF3C7',

  success: '#10B981',
  successBright: '#16A34A',
  successText: '#036B4D',
  successSurface: '#DCFCE7',
  successBorder: '#86EFAC',
  onSuccess: '#062117',

  danger: '#DC2626',
  dangerStrong: '#DC2626',
  dangerText: '#B91C1C',
  dangerTextStrong: '#991B1B',
  dangerDeep: '#991B1B',
  dangerSurface: '#FEE2E2',
  dangerBorder: '#FCA5A5',
  dangerFill: '#FDE2E2',

  womenText: '#B0185A',

  highlight: '#EAB308',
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

/** Switches every colour at once; screens re-render through ThemeRoot. */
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
