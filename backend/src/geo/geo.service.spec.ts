import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GeoService, shortStreet, toSuggestion } from './geo.service';

describe('GeoService', () => {
  const build = (key?: string) =>
    new GeoService({ get: () => key } as unknown as ConfigService);

  afterEach(() => jest.restoreAllMocks());

  it('answers 503 without a key so the app falls back to Google', async () => {
    await expect(build().search('Абая')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('writes addresses the way people say them', () => {
    expect(shortStreet('улица Абая', '12')).toBe('Абая 12');
    expect(shortStreet('Тауелсиздик көшесі', '81')).toBe('Тауелсиздик 81');
    expect(shortStreet(undefined, '5')).toBe('');
  });

  it('titles a shop by its name and a house by its street', () => {
    expect(
      toSuggestion({ name: 'Арай', street: 'Абая', housenumber: '2', result_type: 'amenity', lat: 1, lon: 2 }),
    ).toMatchObject({ title: 'Арай', subtitle: 'Абая 2', lat: 1, lng: 2 });
    expect(
      toSuggestion({ street: 'улица Абая', housenumber: '12', city: 'Талдыкорган', result_type: 'building', lat: 1, lon: 2 }),
    ).toMatchObject({ title: 'Абая 12', subtitle: 'Талдыкорган' });
  });

  it('turns a routing answer into lat,lng pairs with distance and time', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            properties: { distance: 1234.4, time: 181.6 },
            geometry: { type: 'MultiLineString', coordinates: [[[78.37, 45.01], [78.38, 45.02]]] },
          },
        ],
      }),
    } as Response);
    const route = await build('k').route([
      { lat: 45.01, lng: 78.37 },
      { lat: 45.02, lng: 78.38 },
    ]);
    expect(route).toEqual({
      coordinates: [
        [45.01, 78.37],
        [45.02, 78.38],
      ],
      durationSeconds: 182,
      distanceMeters: 1234,
    });
  });

  it('asks Geoapify once for the same spot', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ results: [{ street: 'улица Абая', housenumber: '12', lat: 1, lon: 2 }] }),
    } as Response);
    const service = build('k');
    expect(await service.reverse(45.01561, 78.37391)).toBe('Абая 12');
    expect(await service.reverse(45.01562, 78.37392)).toBe('Абая 12');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
