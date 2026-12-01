import Constants from 'expo-constants';
import { apiClient } from '../api/client';
import { DEFAULT_LOCATION } from './defaultRegion';
import { distanceMeters } from './map';

// Addresses and routes come from OpenStreetMap through our server first:
// OSM has Taldykorgan's house numbers, Google mostly does not. Until the
// server has a Geoapify key it answers 503 and everything below falls back
// to Google exactly as before.
const OSM_PLACE_PREFIX = 'osm:';

/** A place id that carries its own coordinates; getGooglePlaceDetails reads it back. */
export function placeIdForPoint(lat: number, lng: number) {
  return `${OSM_PLACE_PREFIX}${lat},${lng}`;
}

interface OsmSuggestion {
  id: string;
  title: string;
  subtitle: string | null;
  lat: number;
  lng: number;
}

async function searchOsm(query: string, near?: { lat: number; lng: number } | null) {
  const { data } = await apiClient.get<OsmSuggestion[]>('/geo/search', {
    params: { q: query, ...(near ? { lat: near.lat, lng: near.lng } : {}) },
    // Longer than the server waits for Geoapify (6 s), so a slow lookup ends
    // in the server's answer, not in a dropped request that reads as no connection.
    timeout: 10000,
  });
  return Array.isArray(data) ? data : [];
}

interface GoogleAutocompletePrediction {
  description: string;
  place_id: string;
  structured_formatting?: {
    main_text?: string;
    secondary_text?: string;
  };
}

interface GoogleAutocompleteResponse {
  predictions?: GoogleAutocompletePrediction[];
  status: string;
  error_message?: string;
}

interface GooglePlaceDetailsResponse {
  result?: {
    geometry?: {
      location?: {
        lat: number;
        lng: number;
      };
    };
  };
  status: string;
  error_message?: string;
}

interface GoogleGeocodeResponse {
  results?: Array<{
    formatted_address?: string;
    types?: string[];
    geometry?: {
      location?: {
        lat: number;
        lng: number;
      };
    };
  }>;
  status: string;
  error_message?: string;
}

interface GoogleDirectionsResponse {
  routes?: Array<{
    overview_polyline?: {
      points?: string;
    };
    legs?: Array<{
      duration?: {
        value?: number;
      };
      distance?: {
        value?: number;
      };
    }>;
  }>;
  status: string;
  error_message?: string;
}

function cleanAddressPart(value?: string) {
  if (!value) {
    return '';
  }

  return value
    // Google prefixes some Usharal streets with "р." - nobody says it aloud.
    .replace(/^\s*р\.\s*/i, '')
    .replace(/\b\d{6}\b/g, '')
    .replace(/,\s*Казахстан\b/gi, '')
    .replace(/\bКазахстан\b/gi, '')
    .replace(/,\s*Алматы\b/gi, '')
    .replace(/\bАлматы\b/gi, '')
    .replace(/,\s*Almaty\b/gi, '')
    .replace(/\bAlmaty\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .trim()
    .replace(/,$/, '');
}

function shortenAddress(value?: string) {
  const cleaned = cleanAddressPart(value);
  if (!cleaned) {
    return '';
  }

  const [firstPart, secondPart] = cleaned
    .split(',')
    .map((part) => cleanAddressPart(part))
    .filter(Boolean);

  if (!firstPart) {
    return cleaned;
  }

  if (/\d/.test(firstPart) || !secondPart) {
    return firstPart;
  }

  return `${firstPart}, ${secondPart}`;
}

/**
 * A Plus Code is what Google answers with when it knows nothing about a point,
 * and around Usharal that is most of them. "7PF8+4CDJ" tells a driver nothing,
 * so it must never reach the screen - better to say "Точка на карте" and let
 * the pin speak.
 *
 * Both shapes appear: the bare code, and a compound one where the code is
 * glued to a locality ("9G8F+5W Ушарал, Казахстан").
 */
export function isPlusCode(address: string | undefined | null): boolean {
  if (!address) {
    return false;
  }
  const firstToken = address.trim().split(/[\s,]+/)[0] ?? '';
  return /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}$/i.test(firstToken);
}

export function formatGooglePredictionAddress(prediction: GoogleAutocompletePrediction) {
  return shortenAddress(prediction.structured_formatting?.main_text || prediction.description);
}

function getGoogleMapsApiKey() {
  const apiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
    Constants.expoConfig?.extra?.googleMapsApiKey ||
    (Constants.manifest as { extra?: { googleMapsApiKey?: string } } | null | undefined)?.extra
      ?.googleMapsApiKey ||
    (
      Constants.manifest2 as {
        extra?: {
          expoClient?: {
            extra?: {
              googleMapsApiKey?: string;
            };
          };
        };
      } | null | undefined
    )?.extra?.expoClient?.extra?.googleMapsApiKey;
  if (!apiKey || typeof apiKey !== 'string') {
    throw new Error('GOOGLE_MAPS_API_KEY is not configured');
  }

  return apiKey;
}

async function fetchGoogleJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Google Maps request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export async function searchGooglePlaces(
  query: string,
  userLocation?: { lat: number; lng: number } | null,
): Promise<GoogleAutocompletePrediction[]> {
  let osmAnswered = false;
  try {
    const results = await searchOsm(query, userLocation ?? DEFAULT_LOCATION);
    osmAnswered = true;
    if (results.length > 0) {
      // An OSM answer carries its coordinates; the place id keeps them so the
      // details lookup below needs no second request.
      return results.map((item) => ({
        description: item.subtitle ? `${item.title}, ${item.subtitle}` : item.title,
        place_id: placeIdForPoint(item.lat, item.lng),
        structured_formatting: { main_text: item.title, secondary_text: item.subtitle ?? undefined },
      }));
    }
  } catch {
    // fall through to Google
  }
  // Nothing in OSM: Google may still know the place. When OSM did answer,
  // a Google failure just means no suggestions rather than an error.
  const google = searchGoogleAutocomplete(query, userLocation);
  return osmAnswered ? google.catch(() => []) : google;
}

async function searchGoogleAutocomplete(
  query: string,
  userLocation?: { lat: number; lng: number } | null,
): Promise<GoogleAutocompletePrediction[]> {

  const apiKey = getGoogleMapsApiKey();
  const anchor = userLocation ?? DEFAULT_LOCATION;
  const url =
    `https://maps.googleapis.com/maps/api/place/autocomplete/json?` +
    `input=${encodeURIComponent(query)}` +
    `&key=${encodeURIComponent(apiKey)}` +
    `&language=ru` +
    `&components=country:kz` +
    `&location=${anchor.lat},${anchor.lng}` +
    `&radius=50000` +
    `&types=geocode`;

  const data = await fetchGoogleJson<GoogleAutocompleteResponse>(url);
  if (data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
    throw new Error(data.error_message || `Google autocomplete status: ${data.status}`);
  }

  return data.predictions ?? [];
}

export async function getGooglePlaceDetails(placeId: string) {
  if (placeId.startsWith(OSM_PLACE_PREFIX)) {
    const [lat, lng] = placeId.slice(OSM_PLACE_PREFIX.length).split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng };
    }
  }

  const apiKey = getGoogleMapsApiKey();
  const url =
    `https://maps.googleapis.com/maps/api/place/details/json?` +
    `place_id=${encodeURIComponent(placeId)}` +
    `&key=${encodeURIComponent(apiKey)}` +
    `&language=ru` +
    `&fields=geometry/location`;

  const data = await fetchGoogleJson<GooglePlaceDetailsResponse>(url);
  if (data.status !== 'OK' || !data.result?.geometry?.location) {
    throw new Error(data.error_message || `Google place details status: ${data.status}`);
  }

  return data.result.geometry.location;
}

export async function reverseGeocodeWithGoogle(lat: number, lng: number) {
  try {
    const { data } = await apiClient.get<{ address: string }>('/geo/reverse', {
      params: { lat, lng },
      timeout: 10000,
    });
    if (data?.address) {
      return data.address;
    }
  } catch {
    // fall through to Google
  }

  const apiKey = getGoogleMapsApiKey();
  const url =
    `https://maps.googleapis.com/maps/api/geocode/json?` +
    `latlng=${lat},${lng}` +
    `&key=${encodeURIComponent(apiKey)}` +
    `&language=ru`;

  const data = await fetchGoogleJson<GoogleGeocodeResponse>(url);
  if (data.status !== 'OK' || !data.results?.length) {
    throw new Error(data.error_message || `Google geocode status: ${data.status}`);
  }

  const preferredResult =
    data.results.find((result) =>
      result.types?.some((type) =>
        ['street_address', 'premise', 'subpremise', 'route', 'intersection'].includes(type),
      ),
    ) ??
    data.results.find(
      (result) =>
        result.formatted_address &&
        !isPlusCode(result.formatted_address) &&
        !result.types?.includes('plus_code'),
    ) ??
    null;

  // Deliberately no `?? data.results[0]` fallback: when every result Google
  // has is a Plus Code, that last line is what put "7PF8+4CDJ" on screen as
  // the pickup address.
  const address = preferredResult
    ? shortenAddress(preferredResult.formatted_address)
    : '';

  return isPlusCode(address) || !address ? '' : address;
}

export async function geocodeAddressWithGoogle(
  address: string,
  userLocation?: { lat: number; lng: number } | null,
) {
  const anchor = userLocation ?? DEFAULT_LOCATION;
  try {
    const [first] = await searchOsm(address, anchor);
    if (first) {
      return {
        address: first.title,
        lat: first.lat,
        lng: first.lng,
        distanceFromUserKm: haversineDistanceKm(anchor.lat, anchor.lng, first.lat, first.lng),
      };
    }
  } catch {
    // fall through to Google
  }

  const apiKey = getGoogleMapsApiKey();
  const url =
    `https://maps.googleapis.com/maps/api/geocode/json?` +
    `address=${encodeURIComponent(address)}` +
    `&key=${encodeURIComponent(apiKey)}` +
    `&language=ru` +
    `&region=kz` +
    `&components=country:KZ`;

  const data = await fetchGoogleJson<GoogleGeocodeResponse>(url);
  if (data.status !== 'OK' || !data.results?.length) {
    throw new Error(data.error_message || `Google geocode status: ${data.status}`);
  }

  const preferredResult =
    data.results.find((result) =>
      result.types?.some((type) =>
        ['street_address', 'premise', 'subpremise', 'route', 'intersection'].includes(type),
      ),
    ) ??
    data.results[0];

  const location = preferredResult.geometry?.location;
  if (!location) {
    throw new Error('Google geocode result has no location');
  }

  return {
    address: shortenAddress(preferredResult.formatted_address) || shortenAddress(address),
    lat: location.lat,
    lng: location.lng,
    distanceFromUserKm:
      userLocation
        ? haversineDistanceKm(userLocation.lat, userLocation.lng, location.lat, location.lng)
        : haversineDistanceKm(anchor.lat, anchor.lng, location.lat, location.lng),
  };
}

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  return distanceMeters({ lat: lat1, lng: lng1 }, { lat: lat2, lng: lng2 }) / 1000;
}

function decodePolyline(encoded: string) {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coordinates: Array<{ latitude: number; longitude: number }> = [];

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte: number;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    result = 0;
    shift = 0;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    coordinates.push({
      latitude: lat / 1e5,
      longitude: lng / 1e5,
    });
  }

  return coordinates;
}

export async function getGoogleDirections(params: {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  waypoints?: Array<{ lat: number; lng: number }>;
}) {
  try {
    const { data } = await apiClient.post<{
      coordinates: Array<[number, number]>;
      durationSeconds: number;
      distanceMeters: number;
    }>(
      '/geo/route',
      { points: [params.origin, ...(params.waypoints ?? []), params.destination] },
      { timeout: 8000 },
    );
    if (data?.coordinates?.length >= 2) {
      return {
        coordinates: data.coordinates.map(([latitude, longitude]) => ({ latitude, longitude })),
        durationSeconds: data.durationSeconds,
        distanceMeters: data.distanceMeters,
      };
    }
  } catch {
    // fall through to Google
  }

  const apiKey = getGoogleMapsApiKey();
  const waypointString =
    params.waypoints && params.waypoints.length > 0
      ? `&waypoints=${encodeURIComponent(
          params.waypoints.map((point) => `${point.lat},${point.lng}`).join('|'),
        )}`
      : '';

  const url =
    `https://maps.googleapis.com/maps/api/directions/json?` +
    `origin=${params.origin.lat},${params.origin.lng}` +
    `&destination=${params.destination.lat},${params.destination.lng}` +
    `${waypointString}` +
    `&mode=driving` +
    `&language=ru` +
    `&key=${encodeURIComponent(apiKey)}`;

  const data = await fetchGoogleJson<GoogleDirectionsResponse>(url);
  if (data.status !== 'OK' || !data.routes?.length) {
    throw new Error(data.error_message || `Google directions status: ${data.status}`);
  }

  const route = data.routes[0];
  const polyline = route.overview_polyline?.points ?? '';
  const coordinates = polyline ? decodePolyline(polyline) : [];
  const durationSeconds = (route.legs ?? []).reduce(
    (sum, leg) => sum + (leg.duration?.value ?? 0),
    0,
  );
  const distanceMeters = (route.legs ?? []).reduce(
    (sum, leg) => sum + (leg.distance?.value ?? 0),
    0,
  );

  return {
    coordinates,
    durationSeconds,
    distanceMeters,
  };
}
