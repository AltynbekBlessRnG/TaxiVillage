import { apiClient } from './client';
import { reverseGeocodeWithGoogle } from '../utils/googleMaps';
import { t } from '../i18n';

export type PlaceKind = 'POI' | 'STREET' | 'AREA';

export interface NearestPlace {
  id: string;
  name: string;
  kind: PlaceKind;
  category: string | null;
  lat: number;
  lng: number;
  distanceM: number;
}

export interface NearestPlaceAnswer {
  label: string | null;
  place: NearestPlace | null;
  street: NearestPlace | null;
}

export interface PlaceSuggestion {
  id: string;
  name: string;
  kind: PlaceKind;
  lat: number;
  lng: number;
  /** "Больница", "Школа"... when the server knows the kind of place. */
  categoryLabel?: string | null;
}

/** Nearest named landmark from our own village directory. */
export async function fetchNearestPlace(
  lat: number,
  lng: number,
): Promise<NearestPlaceAnswer | null> {
  try {
    const { data } = await apiClient.get<NearestPlaceAnswer>('/places/nearest', {
      params: { lat, lng },
    });
    return data;
  } catch {
    return null;
  }
}

export async function searchPlaces(
  query: string,
  near?: { lat: number; lng: number } | null,
): Promise<PlaceSuggestion[]> {
  try {
    const { data } = await apiClient.get<PlaceSuggestion[]>('/places/search', {
      // The nearer of two schools comes first.
      params: { q: query, ...(near ? { lat: near.lat, lng: near.lng } : {}) },
    });
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/**
 * What to write in the address field for a point the person picked on the map.
 *
 * A house number is what a driver needs, and Google now has them for most of
 * Usharal ("Омарова 12а"), so it goes first. Our own directory still names the
 * spot when someone stands at a landmark people know, and it is the answer
 * whenever Google has no house there - where Google's only reply would be a
 * Plus Code, which never reaches the screen.
 */
export async function resolveAddressForPoint(lat: number, lng: number): Promise<string> {
  const [nearest, geocoded] = await Promise.all([
    fetchNearestPlace(lat, lng),
    reverseGeocodeWithGoogle(lat, lng).catch(() => ''),
  ]);

  const house = /\d/.test(geocoded) ? geocoded : '';
  if (house) {
    const landmark = nearest?.place;
    return landmark && landmark.distanceM <= 40 ? `${landmark.name}, ${house}` : house;
  }

  if (nearest?.label) {
    return nearest.label;
  }

  if (geocoded) {
    return geocoded;
  }

  return t("Точка на карте");
}
