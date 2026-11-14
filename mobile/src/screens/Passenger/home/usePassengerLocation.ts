import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { apiClient } from '../../../api/client';
import { usePassengerFlowStore } from './usePassengerFlowStore';

const LOCATING_PLACEHOLDER = 'Определяем адрес...';

// Without a fix the pickup line must stop saying it is still looking: indoors,
// with location off or on a slow cheap phone the first fix may never come, and
// a person left reading «Определяем адрес…» doesn't know they can type it.
function askForPickup() {
  const { fromAddress, setFromAddress } = usePassengerFlowStore.getState();
  if (fromAddress === LOCATING_PLACEHOLDER) {
    setFromAddress('Откуда вас забрать?');
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

type UserProfile = { fullName?: string; phone?: string; avatarUrl?: string | null } | null;
type Coord = { lat: number; lng: number } | null;

export function usePassengerLocation(params: {
  onResolvedCurrentLocation?: (coords: { lat: number; lng: number }) => Promise<void> | void;
}) {
  const { onResolvedCurrentLocation } = params;
  const onResolvedCurrentLocationRef = useRef(onResolvedCurrentLocation);
  const [userProfile, setUserProfile] = useState<UserProfile>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [userLocation, setUserLocation] = useState<Coord>(null);
  const [mapCenter, setMapCenter] = useState<Coord>(null);

  useEffect(() => {
    onResolvedCurrentLocationRef.current = onResolvedCurrentLocation;
  }, [onResolvedCurrentLocation]);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await apiClient.get('/users/me');
      setUserProfile({
        fullName: res.data.passenger?.fullName,
        phone: res.data.phone,
        avatarUrl: res.data.avatarUrl ?? null,
      });
    } catch {
      setUserProfile({ fullName: 'Пользователь', phone: '', avatarUrl: null });
    } finally {
      setProfileReady(true);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      await refreshProfile();
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        askForPickup();
        return;
      }

      const apply = async (position: Location.LocationObject) => {
        const coords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        setUserLocation(coords);
        setMapCenter(coords);
        await onResolvedCurrentLocationRef.current?.(coords);
      };

      // The phone's last fix is there at once and is usually the same street;
      // the fresh one replaces it when it arrives.
      const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 })
        .catch(() => null);
      if (lastKnown) {
        await apply(lastKnown);
      }

      const fresh = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        15000,
      ).catch(() => null);
      if (fresh) {
        // Up to 15 s have passed: if the pickup is no longer the point we put
        // there, the person chose it themselves and the late fix must not
        // overwrite it.
        const current = usePassengerFlowStore.getState().fromCoord;
        const untouched = !lastKnown || (current
          && current.lat === lastKnown.coords.latitude
          && current.lng === lastKnown.coords.longitude);
        if (untouched) {
          await apply(fresh);
        }
      } else if (!lastKnown) {
        askForPickup();
      }
    };

    init().catch(askForPickup);
  }, [refreshProfile]);

  // The my-location button: with no fix yet it must try again rather than do
  // nothing, or someone who walked to a window has no way to retry.
  const locateNow = useCallback(async () => {
    const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
    if (permission?.status !== 'granted') {
      askForPickup();
      return false;
    }
    const position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      10000,
    ).catch(() => null);
    if (!position) {
      return false;
    }
    const coords = { lat: position.coords.latitude, lng: position.coords.longitude };
    setUserLocation(coords);
    setMapCenter(coords);
    await onResolvedCurrentLocationRef.current?.(coords);
    return true;
  }, []);

  return {
    locateNow,
    userProfile,
    refreshProfile,
    profileReady,
    userLocation,
    setUserLocation,
    mapCenter,
    setMapCenter,
  };
}
