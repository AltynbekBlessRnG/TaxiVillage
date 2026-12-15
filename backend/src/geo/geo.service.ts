import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

/** Town centre, used when the passenger's location is unknown. */
const USHARAL = { lat: 46.1725, lng: 80.9333 };
/** Covers the Alakol district (Koktuma, Kabanbay, the lake shore). */
const SEARCH_RADIUS_M = 100_000;
import { ConfigService } from '@nestjs/config';

/**
 * Address search, reverse geocoding and driving routes on OpenStreetMap data,
 * through Geoapify. OSM knows Taldykorgan's house numbers far better than
 * Google does, and the key stays on the server instead of inside the app.
 *
 * Without GEOAPIFY_API_KEY every call answers 503 and the app falls back to
 * Google on its own, so the server can ship before the key exists.
 */

const API = 'https://api.geoapify.com/v1';
const TIMEOUT_MS = 6000;
const REVERSE_CACHE_SIZE = 2000;

export interface GeoSuggestion {
  id: string;
  title: string;
  subtitle: string | null;
  lat: number;
  lng: number;
}

export interface GeoRoute {
  coordinates: Array<[number, number]>;
  durationSeconds: number;
  distanceMeters: number;
}

interface GeoapifyResult {
  place_id?: string;
  name?: string;
  street?: string;
  housenumber?: string;
  city?: string;
  district?: string;
  suburb?: string;
  address_line1?: string;
  address_line2?: string;
  formatted?: string;
  result_type?: string;
  lat: number;
  lon: number;
}

/** "улица Абая, 12" → "Абая 12": how people say addresses here. */
export function shortStreet(street?: string, housenumber?: string) {
  const name = (street ?? '')
    .replace(/^(улица|ул\.|проспект|пр\.|переулок|пер\.|микрорайон|мкр\.?)\s+/i, '')
    .replace(/\s+(улица|көшесі|даңғылы|проспект)$/i, '')
    .trim();
  if (!name) {
    return '';
  }
  return housenumber ? `${name} ${housenumber}` : name;
}

export function toSuggestion(result: GeoapifyResult): GeoSuggestion {
  const street = shortStreet(result.street, result.housenumber);
  const isPlace = result.result_type === 'amenity' || (result.name && result.name !== result.street);
  const title = (isPlace ? result.name : street) || result.address_line1 || result.formatted || '';
  const area = result.suburb || result.district || result.city || null;
  const subtitle = isPlace ? street || area : area;
  return {
    id: result.place_id ?? `${result.lat},${result.lon}`,
    title,
    subtitle: subtitle && subtitle !== title ? subtitle : null,
    lat: result.lat,
    lng: result.lon,
  };
}

@Injectable()
export class GeoService {
  private readonly logger = new Logger(GeoService.name);
  private readonly reverseCache = new Map<string, string>();

  constructor(private readonly config: ConfigService) {}

  private get apiKey() {
    return this.config.get<string>('GEOAPIFY_API_KEY')?.trim() || '';
  }

  get enabled() {
    return Boolean(this.apiKey);
  }

  private async request<T>(path: string, params: Record<string, string | number>): Promise<T> {
    if (!this.enabled) {
      throw new ServiceUnavailableException('GEO_PROVIDER_DISABLED');
    }
    const url = new URL(`${API}${path}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }
    url.searchParams.set('apiKey', this.apiKey);
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((error) => {
      this.logger.warn(`geoapify ${path} failed: ${error}`);
      throw new ServiceUnavailableException('GEO_PROVIDER_UNAVAILABLE');
    });
    if (!response.ok) {
      this.logger.warn(`geoapify ${path} answered ${response.status}`);
      throw new ServiceUnavailableException('GEO_PROVIDER_UNAVAILABLE');
    }
    return response.json() as Promise<T>;
  }

  async search(query: string, near?: { lat: number; lng: number }, limit = 8): Promise<GeoSuggestion[]> {
    const text = query.trim();
    if (text.length < 2) {
      return [];
    }
    const data = await this.request<{ results?: GeoapifyResult[] }>('/geocode/autocomplete', {
      text,
      lang: 'ru',
      format: 'json',
      limit,
      // Only the district: a "Базар" in another region 270 km away is never
      // the one a passenger in Usharal means, and nothing warns them.
      filter: `circle:${USHARAL.lng},${USHARAL.lat},${SEARCH_RADIUS_M}`,
      // Without the passenger's location, results lean towards Usharal, not
      // the whole country: a "Базар" 270 km away is never the one they mean.
      bias: `proximity:${(near ?? USHARAL).lng},${(near ?? USHARAL).lat}`,
    });
    // The provider can list one place several times; the same title and area
    // shown twice only makes the list harder to read.
    const seen = new Set<string>();
    return (data.results ?? [])
      .map(toSuggestion)
      .filter((item) => item.title)
      .filter((item) => {
        const key = `${item.title}|${item.subtitle ?? ''}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
  }

  async reverse(lat: number, lng: number): Promise<string> {
    // ~10 m grid: the pin wobbling under a finger should not cost a request.
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = this.reverseCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const data = await this.request<{ results?: GeoapifyResult[] }>('/geocode/reverse', {
      lat,
      lon: lng,
      lang: 'ru',
      format: 'json',
      limit: 1,
    });
    const result = data.results?.[0];
    const address = result ? shortStreet(result.street, result.housenumber) || result.name || '' : '';
    if (this.reverseCache.size >= REVERSE_CACHE_SIZE) {
      const oldest = this.reverseCache.keys().next().value;
      if (oldest !== undefined) {
        this.reverseCache.delete(oldest);
      }
    }
    this.reverseCache.set(key, address);
    return address;
  }

  async route(points: Array<{ lat: number; lng: number }>): Promise<GeoRoute> {
    const data = await this.request<{
      features?: Array<{
        properties?: { distance?: number; time?: number };
        geometry?: { type: string; coordinates: number[][][] | number[][] };
      }>;
    }>('/routing', {
      waypoints: points.map((point) => `${point.lat},${point.lng}`).join('|'),
      mode: 'drive',
      lang: 'ru',
    });
    const feature = data.features?.[0];
    if (!feature?.geometry) {
      throw new ServiceUnavailableException('GEO_ROUTE_NOT_FOUND');
    }
    const lines =
      feature.geometry.type === 'MultiLineString'
        ? (feature.geometry.coordinates as number[][][])
        : [feature.geometry.coordinates as number[][]];
    return {
      // [lat, lng] pairs: the app's own order, half the JSON of objects.
      coordinates: lines.flat().map(([lon, lat]) => [lat, lon] as [number, number]),
      durationSeconds: Math.round(feature.properties?.time ?? 0),
      distanceMeters: Math.round(feature.properties?.distance ?? 0),
    };
  }
}
