import { useEffect, useState } from 'react';
import { searchPlaces } from '../api/places';
import {
  formatGooglePredictionAddress,
  getGooglePlaceDetails,
  placeIdForPoint,
  searchGooglePlaces,
} from '../utils/googleMaps';

export type AddressSuggestion = {
  id: string;
  title: string;
  subtitle?: string;
  /** What goes into the field once picked. */
  address: string;
};

/**
 * Suggestions for a typed address: the village directory first ("больница",
 * "базар"), then street addresses. Pass an empty query to switch it off.
 */
export function useAddressSuggestions(query: string) {
  const [results, setResults] = useState<AddressSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  /** The query the results belong to, so "nothing found" is not shown early. */
  const [searched, setSearched] = useState('');
  const text = query.trim();

  useEffect(() => {
    setSearched('');
    // The last list stays until the next one is ready, so it does not blink.
    if (text.length < 3) {
      setResults([]);
      setLoading(false);
      return undefined;
    }
    let current = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      const [places, addresses] = await Promise.all([
        searchPlaces(text).catch(() => []),
        searchGooglePlaces(text).catch(() => []),
      ]);
      if (!current) {
        return;
      }
      const found: AddressSuggestion[] = [
        ...places.slice(0, 5).map((place) => ({
          id: placeIdForPoint(place.lat, place.lng),
          title: place.name,
          subtitle: place.categoryLabel || undefined,
          address: place.name,
        })),
        ...addresses.map((prediction) => ({
          id: prediction.place_id,
          title: prediction.structured_formatting?.main_text || prediction.description,
          subtitle: prediction.structured_formatting?.secondary_text,
          address: formatGooglePredictionAddress(prediction),
        })),
      ];
      const ids = new Set<string>();
      setResults(found.filter((item) => !ids.has(item.id) && ids.add(item.id)).slice(0, 7));
      setSearched(text);
      setLoading(false);
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  return { results, loading, nothingFound: Boolean(searched) && searched === text && results.length === 0 };
}

export const suggestionPoint = (suggestion: AddressSuggestion) => getGooglePlaceDetails(suggestion.id);
