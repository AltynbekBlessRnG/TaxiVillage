/**
 * Search over the village directory the way people actually type:
 * "больница", "базар", "мектеп", "апттека", "bazar".
 *
 * Pure functions so the ranking can be tested without a database.
 */

export interface SearchablePlace {
  id: string;
  name: string;
  aliases: string[];
  kind: string;
  category: string | null;
  lat: number;
  lng: number;
}

/**
 * What people call a kind of place, in Russian and Kazakh, mapped to the OSM
 * categories the seed stores ("amenity:hospital", "shop:supermarket", ...).
 * Words are already normalised (see normalize()).
 */
const CATEGORY_WORDS: Array<{ words: string[]; categories: string[]; label: string }> = [
  {
    words: ['больница', 'црб', 'аурухана', 'госпиталь', 'стационар'],
    categories: ['amenity:hospital', 'healthcare:hospital'],
    label: 'Больница',
  },
  {
    words: ['поликлиника', 'клиника', 'емхана', 'медпункт', 'фап', 'врач'],
    categories: ['amenity:clinic', 'amenity:doctors', 'healthcare:clinic', 'healthcare:doctor', 'amenity:hospital'],
    label: 'Поликлиника',
  },
  { words: ['аптека', 'дәріхана'], categories: ['amenity:pharmacy', 'healthcare:pharmacy'], label: 'Аптека' },
  { words: ['стоматология', 'стоматолог', 'зубной', 'тис'], categories: ['amenity:dentist', 'healthcare:dentist'], label: 'Стоматология' },
  {
    words: ['базар', 'рынок', 'базары'],
    categories: ['amenity:marketplace', 'shop:mall'],
    label: 'Базар',
  },
  { words: ['школа', 'мектеп', 'гимназия', 'лицей'], categories: ['amenity:school'], label: 'Школа' },
  {
    words: ['садик', 'детсад', 'детский сад', 'балабақша', 'ясли'],
    categories: ['amenity:kindergarten', 'amenity:childcare'],
    label: 'Детский сад',
  },
  { words: ['колледж', 'училище', 'техникум'], categories: ['amenity:college', 'amenity:university'], label: 'Колледж' },
  {
    words: ['акимат', 'аким', 'әкімдік', 'администрация'],
    categories: ['amenity:townhall', 'office:government'],
    label: 'Акимат',
  },
  {
    words: ['магазин', 'дүкен', 'супермаркет', 'маркет', 'продукты', 'азық'],
    categories: ['shop:supermarket', 'shop:convenience', 'shop:general', 'shop:grocery', 'shop:food'],
    label: 'Магазин',
  },
  { words: ['кафе', 'столовая', 'асхана', 'ресторан', 'мейрамхана'], categories: ['amenity:cafe', 'amenity:restaurant', 'amenity:fast_food'], label: 'Кафе' },
  { words: ['заправка', 'азс', 'бензин', 'жанармай'], categories: ['amenity:fuel'], label: 'Заправка' },
  { words: ['мечеть', 'мешіт', 'намазхана'], categories: ['amenity:place_of_worship'], label: 'Мечеть' },
  { words: ['церковь', 'храм'], categories: ['amenity:place_of_worship'], label: 'Храм' },
  { words: ['почта', 'казпочта', 'пошта'], categories: ['amenity:post_office'], label: 'Почта' },
  { words: ['банк', 'банкомат', 'каспи', 'халық'], categories: ['amenity:bank', 'amenity:atm'], label: 'Банк' },
  { words: ['полиция', 'полицея', 'милиция'], categories: ['amenity:police'], label: 'Полиция' },
  { words: ['вокзал', 'автовокзал', 'автостанция', 'автобекет', 'станция'], categories: ['amenity:bus_station', 'public_transport:station'], label: 'Автовокзал' },
  { words: ['гостиница', 'отель', 'қонақ үй', 'хостел'], categories: ['tourism:hotel', 'tourism:guest_house', 'tourism:hostel', 'tourism:motel'], label: 'Гостиница' },
  { words: ['стадион', 'спортзал', 'спорткомплекс'], categories: ['leisure:stadium', 'leisure:sports_centre', 'leisure:pitch'], label: 'Спорт' },
  { words: ['парк', 'сквер', 'саябақ'], categories: ['leisure:park'], label: 'Парк' },
  { words: ['цон', 'халыққа қызмет', 'спецон'], categories: ['office:government', 'amenity:townhall'], label: 'ЦОН' },
];

const CATEGORY_LABEL = new Map<string, string>();
for (const group of CATEGORY_WORDS) {
  for (const category of group.categories) {
    if (!CATEGORY_LABEL.has(category)) {
      CATEGORY_LABEL.set(category, group.label);
    }
  }
}

/** A human name for a stored OSM category, if we have one. */
export function categoryLabel(category: string | null | undefined): string | null {
  return category ? CATEGORY_LABEL.get(category) ?? null : null;
}

const KAZAKH_FOLD: Record<string, string> = {
  ә: 'а', ғ: 'г', қ: 'к', ң: 'н', ө: 'о', ұ: 'у', ү: 'у', һ: 'х', і: 'и', ё: 'е', й: 'и',
};

// Latin as people type on a phone without a Cyrillic layout: "bazar", "shkola".
const LATIN_DIGRAPHS: Array<[string, string]> = [
  ['shch', 'щ'], ['sch', 'щ'], ['sh', 'ш'], ['ch', 'ч'], ['zh', 'ж'], ['kh', 'х'],
  ['ts', 'ц'], ['ya', 'я'], ['yu', 'ю'], ['yo', 'е'], ['ye', 'е'],
];
const LATIN_LETTERS: Record<string, string> = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'ж', k: 'к', l: 'л',
  m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'кс',
  y: 'ы', z: 'з',
};

/** Lowercase, Kazakh letters folded to Russian ones, Latin transliterated, punctuation out. */
export function normalize(value: string): string {
  let text = value.toLowerCase().replace(/[«»"'`.,()№#-]/g, ' ');
  text = text.replace(/[әғқңөұүһіёй]/g, (char) => KAZAKH_FOLD[char] ?? char);
  if (/[a-z]/.test(text)) {
    for (const [from, to] of LATIN_DIGRAPHS) {
      text = text.split(from).join(to);
    }
    text = text.replace(/[a-z]/g, (char) => LATIN_LETTERS[char] ?? char);
  }
  return text.replace(/\s+/g, ' ').trim();
}

/** Edit distance with transpositions, cut off early once it exceeds `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) {
    return max + 1;
  }
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i += 1) {
    rows.push([i]);
  }
  for (let j = 1; j <= b.length; j += 1) {
    rows[0][j] = j;
  }
  for (let i = 1; i <= a.length; i += 1) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, rows[i - 2][j - 2] + 1);
      }
      rows[i][j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) {
      return max + 1;
    }
  }
  return rows[a.length][b.length];
}

/** How many typos a word of this length may carry and still match. */
function typoBudget(length: number) {
  if (length >= 8) return 2;
  if (length >= 4) return 1;
  return 0;
}

/** True when `word` is `target` or a prefix of it, give or take a typo. */
function fuzzyPrefix(word: string, target: string): boolean {
  if (target.startsWith(word)) {
    return true;
  }
  const budget = typoBudget(word.length);
  if (budget === 0) {
    return false;
  }
  // Compare against the same-length start of the target, and the whole of it.
  return (
    editDistance(word, target.slice(0, word.length), budget) <= budget ||
    editDistance(word, target, budget) <= budget
  );
}

/** Categories the query asks for by meaning ("больница" -> hospitals). */
export function categoriesForQuery(query: string): Set<string> {
  const words = normalize(query).split(' ').filter(Boolean);
  const found = new Set<string>();
  for (const group of CATEGORY_WORDS) {
    const groupWords = group.words.map(normalize);
    const hit = words.some((word) =>
      groupWords.some((target) => word.length >= 3 && fuzzyPrefix(word, target)),
    ) || groupWords.some((target) => target.includes(' ') && normalize(query).includes(target));
    if (hit) {
      group.categories.forEach((category) => found.add(category));
    }
  }
  return found;
}

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/**
 * Scores a place against a query; 0 means no match. Name matches beat
 * matches by kind of place, which beat typo matches.
 */
export function scorePlace(place: SearchablePlace, query: string, wanted: Set<string>): number {
  const q = normalize(query);
  if (!q) return 0;
  const names = [place.name, ...place.aliases].map(normalize);
  const queryWords = q.split(' ').filter(Boolean);

  let best = 0;
  for (const name of names) {
    // One tier for every kind of name hit, so that between two schools found
    // by "школа" the nearer one wins rather than the one whose name starts
    // with the word.
    if (name === q) best = Math.max(best, 100);
    else if (name.includes(q)) best = Math.max(best, 90);
    else {
      const nameWords = name.split(' ').filter(Boolean);
      // Every word of the query must match some word of the name, typos allowed.
      const allMatch = queryWords.every((word) => nameWords.some((target) => fuzzyPrefix(word, target)));
      if (allMatch) best = Math.max(best, 60);
    }
  }
  if (place.category && wanted.has(place.category)) {
    best = Math.max(best, 70);
  }
  return best;
}

export function rankPlaces<T extends SearchablePlace>(
  places: T[],
  query: string,
  near?: { lat: number; lng: number },
  limit = 10,
): T[] {
  const wanted = categoriesForQuery(query);
  return places
    .map((place) => ({
      place,
      score: scorePlace(place, query, wanted),
      distance: near ? distanceM(near.lat, near.lng, place.lat, place.lng) : 0,
    }))
    .filter((item) => item.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        // Points of interest before streets of the same score: "Абая" the
        // school is what people mean more often than half the street.
        (a.place.kind === 'POI' ? 0 : 1) - (b.place.kind === 'POI' ? 0 : 1) ||
        a.distance - b.distance ||
        a.place.name.localeCompare(b.place.name, 'ru'),
    )
    .slice(0, limit)
    .map((item) => item.place);
}
