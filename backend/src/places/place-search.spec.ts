import { categoriesForQuery, editDistance, normalize, rankPlaces } from './place-search';

const place = (
  id: string,
  name: string,
  category: string | null,
  kind = 'POI',
  lat = 46.17,
  lng = 80.93,
  aliases: string[] = [],
) => ({ id, name, aliases, kind, category, lat, lng });

const directory = [
  place('crb', 'Алакольская ЦРБ', 'amenity:hospital'),
  place('school1', 'Школа-гимназия имени Абая', 'amenity:school', 'POI', 46.172, 80.935),
  place('school2', 'Средняя школа №2', 'amenity:school', 'POI', 46.19, 80.95),
  place('bazar', 'Центральный рынок', 'amenity:marketplace'),
  place('pharm', 'Аптека Здоровье', 'amenity:pharmacy'),
  place('shop', 'Алатау', 'shop:convenience', 'POI', 46.17, 80.93, ['магазин алатау']),
  place('abaya', 'улица Абая', 'residential', 'STREET'),
  place('akimat', 'Аппарат акима Алакольского района', 'amenity:townhall'),
];

const ids = (query: string, near?: { lat: number; lng: number }) =>
  rankPlaces(directory, query, near).map((item) => item.id);

describe('place search', () => {
  it('finds a place by what it is, not only by its name', () => {
    expect(ids('больница')).toEqual(['crb']);
    expect(ids('базар')).toEqual(['bazar']);
    expect(ids('акимат')).toContain('akimat');
  });

  it('understands Kazakh words for kinds of places', () => {
    expect(ids('мектеп')).toEqual(expect.arrayContaining(['school1', 'school2']));
    expect(ids('дәріхана')).toEqual(['pharm']);
    expect(ids('аурухана')).toEqual(['crb']);
  });

  it('forgives typos', () => {
    expect(ids('бальница')).toEqual(['crb']);
    expect(ids('апттека')).toEqual(['pharm']);
    expect(ids('алатуа')).toContain('shop');
  });

  it('reads Latin typing', () => {
    expect(normalize('bazar')).toBe('базар');
    expect(ids('bazar')).toEqual(['bazar']);
    expect(ids('shkola')).toEqual(expect.arrayContaining(['school1', 'school2']));
  });

  it('puts a name match first, then the place, then the street', () => {
    expect(ids('абая')).toEqual(['school1', 'abaya']);
  });

  it('puts the nearer of two schools first', () => {
    expect(ids('школа', { lat: 46.19, lng: 80.95 })[0]).toBe('school2');
    expect(ids('школа', { lat: 46.172, lng: 80.935 })[0]).toBe('school1');
  });

  it('does not invent matches for short or unrelated words', () => {
    expect(ids('ж')).toEqual([]);
    expect(ids('трактор')).toEqual([]);
    expect(categoriesForQuery('кот').size).toBe(0);
  });

  it('counts a swap of two letters as one typo', () => {
    expect(editDistance('апетка', 'аптека', 2)).toBe(1);
  });
});
