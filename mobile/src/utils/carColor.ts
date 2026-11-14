/**
 * Drivers type their car's colour by hand ("Белый", "серебристый", "black"),
 * so the app reads the word and turns it into paint for the car icon the
 * passenger looks for in the street. Unknown words get a neutral grey rather
 * than a guess.
 */
const PAINT: Array<[RegExp, string]> = [
  [/бел|white|перламутр/i, '#F4F4F5'],
  [/черн|чёрн|black/i, '#18181B'],
  [/серебр|silver|металлик/i, '#C0C4CC'],
  [/сер|gr[ae]y|графит|мокр/i, '#71717A'],
  [/красн|red|бордо|вишн|maroon/i, '#DC2626'],
  [/оранж|orange|рыж/i, '#F97316'],
  [/желт|жёлт|yellow|золот|gold/i, '#EAB308'],
  [/зел[её]н|green|хаки|оливк/i, '#16A34A'],
  [/голуб|light blue|sky|бирюз|cyan/i, '#38BDF8'],
  [/син|blue|navy/i, '#2563EB'],
  [/фиолет|purple|сирен|violet/i, '#7C3AED'],
  [/розов|pink/i, '#EC4899'],
  [/коричн|brown|шоколад|кофе|бронз/i, '#7C4A2D'],
  [/беж|beige|песоч|sand|крем/i, '#D6C3A1'],
];

export const UNKNOWN_CAR_PAINT = '#A1A1AA';

export function carPaint(colorName?: string | null): string {
  const name = String(colorName || '').trim();
  if (!name) {
    return UNKNOWN_CAR_PAINT;
  }
  return PAINT.find(([pattern]) => pattern.test(name))?.[1] ?? UNKNOWN_CAR_PAINT;
}

/** Dark paint vanishes on the app's dark surfaces and needs a lighter plate. */
export function isDarkPaint(hex: string): boolean {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.25;
}
