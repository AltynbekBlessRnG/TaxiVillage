import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { showGuideOnce } from '../GuideScreen';
import { Text } from '../../theme/Typography';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppMap, MapPin, MapRoute, type AppMapRef } from '../../components/map/AppMap';
import * as Location from 'expo-location';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient, logout, setAuthToken } from '../../api/client';
import { createCourierOrdersSocket, createRidesSocket } from '../../api/socket';
import { loadAuth } from '../../storage/authStorage';
import { RideOfferSheet } from '../../components/Driver/RideOfferSheet';
import { DriverSideMenu } from '../../components/Driver/DriverSideMenu';
import { DriverStatusSheet } from '../../components/Driver/DriverStatusSheet';
import {
  startDriverBackgroundTracking,
  stopDriverBackgroundTracking,
} from '../../location/backgroundTracking';
import {
  resetDriverLocationTrackingState,
  sendDriverLocationUpdate,
} from '../../location/driverLiveTracking';
import { resetCourierLocationTrackingState, sendCourierLocationUpdate } from '../../location/courierLiveTracking';
import { buildRegion, buildRouteCoordinates, distanceMeters } from '../../utils/map';
import { ConnectionBanner } from '../../components/ConnectionBanner';
import { getGoogleDirections } from '../../utils/googleMaps';
import { DEFAULT_LOCATION } from '../../utils/defaultRegion';
import { resolveRideRoute } from '../../utils/rideRoute';
import { ensureNotificationPermission } from '../../utils/notifications';
import { useNotificationsInbox } from '../../hooks/useNotificationsInbox';
import { useMessagesSummary } from '../../hooks/useMessagesSummary';
import { useSettledLocation } from '../../hooks/useSettledLocation';
import { colors, currentScheme, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'DriverHome'>;
type SocketState = 'connected' | 'reconnecting' | 'disconnected';

/** How far the driver must move before the drawn route is fetched again. */
const ROUTE_REFRESH_METERS = 50;
/** Moves smaller than this are GPS noise, not the driver moving. */
const LOCATION_JITTER_METERS = 5;
/**
 * The map's own GPS (Android) while the driver waits for an order: Wi-Fi and
 * cell fixes every 15 s are plenty to show the dot and be found by dispatch.
 * Full GPS every 5 s is kept for a trip, when the pickup point matters.
 */
const IDLE_LOCATION_INTERVAL_MS = 15000;
const TRIP_LOCATION_INTERVAL_MS = 5000;
/**
 * iOS ignores the intervals above and reports every fix, about one a second,
 * which kept the phone busy and hot. Distance is the only limit it honours.
 */
const IDLE_LOCATION_DISTANCE_METERS = 30;
const TRIP_LOCATION_DISTANCE_METERS = 10;
const NO_LOCATION = 'no-location';

interface RideOffer {
  id: string;
  fromAddress: string;
  toAddress: string;
  comment?: string;
  stops?: Array<{ address: string; lat: number; lng: number }>;
  estimatedPrice?: number;
  fromLat: number;
  fromLng: number;
  toLat?: number;
  toLng?: number;
  hasRoute?: boolean;
  pickupLocationPrecision?: 'EXACT' | 'LANDMARK_TEXT';
  dropoffLocationPrecision?: 'EXACT' | 'LANDMARK_TEXT';
  passenger?: { user?: { phone?: string | null } | null } | null;
  pickupDistanceKm?: number;
  pickupEtaMinutes?: number;
  offerExpiresInSeconds?: number;
}

export const DriverHomeScreen: React.FC<Props> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const topInset = Math.max(insets.top, 12);
  type DriverModalState = {
    visible: boolean;
    title: string;
    message: string;
    primaryLabel: string;
    secondaryLabel?: string;
    primaryVariant?: 'light' | 'danger';
    onPrimary?: (() => void | Promise<void>) | null;
    onSecondary?: (() => void | Promise<void>) | null;
  };

  const isFocused = useIsFocused();
  const [isOnline, setIsOnline] = useState(false);
  const [currentRideId, setCurrentRideId] = useState<string | null>(null);
  const [currentRide, setCurrentRide] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [incomingOffer, setIncomingOffer] = useState<RideOffer | null>(null);
  // Read by the socket handlers. Having the offer in that effect's deps tore
  // the socket down and rebuilt it with every offer, and an offer sent in
  // that gap never reached the driver.
  const incomingOfferIdRef = useRef<string | null>(null);
  incomingOfferIdRef.current = incomingOffer?.id ?? null;
  const [socketState, setSocketState] = useState<SocketState>('disconnected');
  const [currentIntercityTrip, setCurrentIntercityTrip] = useState<any>(null);
  const switchingModeRef = useRef(false);
  const [currentCourierOrder, setCurrentCourierOrder] = useState<any>(null);
  const [availableCourierOrders, setAvailableCourierOrders] = useState<any[]>([]);
  const [courierLocation, setCourierLocation] = useState<{ lat: number; lng: number } | null>(null);
  // A planned intercity trip may be days away; only boarding and the road
  // itself need trip-grade GPS.
  const hasActiveTrip = Boolean(
    currentRideId ||
      currentCourierOrder ||
      ['BOARDING', 'IN_PROGRESS'].includes(currentIntercityTrip?.status),
  );
  // Routes are fetched from Google per call, so redraw them only once the
  // driver has actually moved, not on every location tick.
  const routeLocation = useSettledLocation(location, ROUTE_REFRESH_METERS);
  const courierRouteLocation = useSettledLocation(courierLocation, ROUTE_REFRESH_METERS);
  const [courierRoute, setCourierRoute] = useState<Array<{ latitude: number; longitude: number }>>([]);
  const [driverRoute, setDriverRoute] = useState<Array<{ latitude: number; longitude: number }>>([]);
  const [metrics, setMetrics] = useState<any>(null);
  const [statusSheetHeight, setStatusSheetHeight] = useState(0);
  const [driverModal, setDriverModal] = useState<DriverModalState>({
    visible: false,
    title: '',
    message: '',
    primaryLabel: t("Понятно"),
  });
  const { unreadCount: unreadNotificationsCount } = useNotificationsInbox();
  const { unreadCount: unreadMessagesCount, refresh: refreshMessagesSummary } = useMessagesSummary({ autoRefresh: false });

  const mapRef = useRef<AppMapRef>(null);
  const currentRideIdRef = useRef<string | null>(null);
  const ridesSocketRef = useRef<ReturnType<typeof createRidesSocket> | null>(null);
  const didBootstrapRef = useRef(false);
  const shellLoadPromiseRef = useRef<Promise<void> | null>(null);
  const lastShellLoadAtRef = useRef(0);

  // `message:sent` only reaches sockets that joined the ride's chat room, and
  // the chat screen was the only thing that ever joined it - a driver with the
  // map open never learned that the passenger had written.
  const joinRideChatRoom = useCallback((rideId: string | null) => {
    if (rideId) {
      ridesSocketRef.current?.emit('join:ride', { rideId });
    }
  }, []);

  // An offer sent while the app was in the background (or closed) reached the
  // driver only as a push. The socket will not resend it, so ask the server
  // for one that is still open whenever this screen comes back to the front.
  // The first time here in this role, walk the person through the app.
  useEffect(() => {
    void showGuideOnce((screen, params) => navigation.navigate(screen, params), 'DRIVER');
  }, [navigation]);

  useEffect(() => {
    if (!isFocused || !isOnline || currentRide) {
      return undefined;
    }
    const pickUpPendingOffer = () => {
      apiClient
        .get('/rides/offer/current')
        .then((res) => {
          if (res.data?.id) {
            setIncomingOffer((current) => current ?? res.data);
          }
        })
        .catch(() => null);
    };
    pickUpPendingOffer();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        pickUpPendingOffer();
      }
    });
    return () => subscription.remove();
  }, [currentRide, isFocused, isOnline]);

  // The menu covers the whole screen, offer included, so a new offer closes it.
  useEffect(() => {
    if (incomingOffer) {
      setIsMenuOpen(false);
    }
  }, [incomingOffer]);

  useEffect(() => {
    currentRideIdRef.current = currentRideId;
    joinRideChatRoom(currentRideId);
  }, [currentRideId, joinRideChatRoom]);

  const loadDriverShell = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && shellLoadPromiseRef.current) {
      return shellLoadPromiseRef.current;
    }

    if (!force && lastShellLoadAtRef.current > 0 && now - lastShellLoadAtRef.current < 1500) {
      return;
    }

    shellLoadPromiseRef.current = (async () => {
      const [profileRes, metricsRes] = await Promise.all([
        apiClient.get('/drivers/profile'),
        apiClient.get('/drivers/metrics', { params: { days: 7 } }).catch(() => ({ data: null })),
      ]);
      let nextProfile = profileRes.data;

      if (
        !nextProfile?.isOnline &&
        nextProfile?.supportsTaxi &&
        nextProfile?.driverMode !== 'TAXI' &&
        !force
      ) {
        try {
          const modeResponse = await apiClient.post('/drivers/mode', { driverMode: 'TAXI' });
          nextProfile = modeResponse.data;
        } catch {
          // Keep the current mode if the server rejects automatic fallback.
        }
      }

      setProfile(nextProfile);
      setIsOnline(Boolean(nextProfile?.isOnline));
      setMetrics(metricsRes.data);

      // Taxi, intercity and courier state do not depend on one another, but
      // they used to be awaited in a row, so opening the screen cost four
      // sequential round trips — and a mode switch reloads the shell, which is
      // what made the tabs feel stuck. Only /rides/:id genuinely waits on
      // something, so it stays nested.
      const loadTaxiState = async () => {
        if (!(nextProfile?.driverMode === 'TAXI' || nextProfile?.supportsTaxi)) {
          setCurrentRideId(null);
          setCurrentRide(null);
          return;
        }

        const currentRideRes = await apiClient.get('/drivers/current-ride').catch(() => ({ data: null }));
        if (!currentRideRes.data?.id) {
          setCurrentRideId(null);
          setCurrentRide(null);
          return;
        }

        const rideRes = await apiClient.get(`/rides/${currentRideRes.data.id}`).catch(() => ({ data: null }));
        setCurrentRideId(currentRideRes.data.id);
        setCurrentRide(rideRes.data ?? null);
      };

      const loadIntercityState = async () => {
        if (!nextProfile?.supportsIntercity) {
          setCurrentIntercityTrip(null);
          return;
        }

        const currentTripRes = await apiClient.get('/intercity-trips/current').catch(() => ({ data: null }));
        setCurrentIntercityTrip(currentTripRes.data);
      };

      const loadCourierState = async () => {
        if (!nextProfile?.supportsCourier) {
          setCurrentCourierOrder(null);
          setAvailableCourierOrders([]);
          return;
        }

        const [currentCourierRes, availableCourierRes] = await Promise.all([
          apiClient.get('/couriers/current-order').catch(() => ({ data: null })),
          apiClient.get('/courier-orders/available').catch(() => ({ data: [] })),
        ]);
        setCurrentCourierOrder(currentCourierRes.data);
        setAvailableCourierOrders(Array.isArray(availableCourierRes.data) ? availableCourierRes.data : []);
      };

      await Promise.all([loadTaxiState(), loadIntercityState(), loadCourierState()]);
    })();

    try {
      await shellLoadPromiseRef.current;
      lastShellLoadAtRef.current = Date.now();
    } finally {
      shellLoadPromiseRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isFocused) {
      return;
    }

    const shouldMarkReady = !didBootstrapRef.current;
    didBootstrapRef.current = true;

    loadDriverShell()
      .catch(() => {
        if (shouldMarkReady) {
          setProfile({});
        }
      })
      .finally(() => {
        if (shouldMarkReady) {
          setProfileReady(true);
        }
      });
    refreshMessagesSummary().catch(() => {});
  }, [isFocused, loadDriverShell, refreshMessagesSummary]);

  // Ask for location as soon as the driver lands here, the way the passenger
  // home does, so "На линии" works on the first tap instead of stopping on a
  // dialog. Only the plain foreground grant: "Всегда" stays behind the button.
  // Waits for the notification dialog the login flow opened, because Android
  // drops a second permission request made while one is on screen.
  useEffect(() => {
    const askUpFront = async () => {
      await ensureNotificationPermission().catch(() => false);
      const current = await Location.getForegroundPermissionsAsync();
      if (current.status !== 'granted' && current.canAskAgain) {
        await Location.requestForegroundPermissionsAsync();
      }
    };
    askUpFront().catch(() => {});
  }, []);

  const closeDriverModal = useCallback(() => {
    setDriverModal((current) => ({
      ...current,
      visible: false,
      onPrimary: null,
      onSecondary: null,
    }));
  }, []);

  const openDriverModal = useCallback((config: Omit<DriverModalState, 'visible'>) => {
    setDriverModal({
      visible: true,
      ...config,
    });
  }, []);

  const confirmLocationDisclosure = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        openDriverModal({
          title: t("Заказы со свёрнутым приложением"),
          message:
            t("Чтобы заказы приходили, когда приложение свёрнуто, Zhetysu Go нужен доступ к геопозиции «Всегда». Сейчас iOS спросит об этом. Отслеживание идёт только пока вы на линии — после перехода офлайн оно останавливается.\n\nМожно отказаться: вы останетесь на линии, но заказы будут приходить только с открытым приложением."),
          primaryLabel: t("Разрешить"),
          secondaryLabel: t("Не сейчас"),
          onPrimary: () => {
            closeDriverModal();
            resolve(true);
          },
          onSecondary: () => {
            closeDriverModal();
            resolve(false);
          },
        });
      }),
    [closeDriverModal, openDriverModal],
  );

  const ensureLocationPermissions = useCallback(async () => {
    // The system dialog is the only thing that can actually grant location, and
    // iOS shows it once. Nothing of ours goes in front of it: the driver taps
    // "На линии" and answers Apple's own question with its own Allow button.
    const currentForeground = await Location.getForegroundPermissionsAsync();
    const foreground =
      currentForeground.status === 'granted' || !currentForeground.canAskAgain
        ? currentForeground
        : await Location.requestForegroundPermissionsAsync();

    if (foreground.status !== 'granted') {
      // Refused before, so the system will not offer the dialog again and
      // Settings is the only way back.
      openDriverModal({
        title: t("Доступ к геолокации"),
        message:
          t("Разрешите доступ к геолокации, чтобы выйти на линию.\n\nНастройки → Zhetysu Go → Геопозиция → «При использовании»."),
        primaryLabel: t("Открыть настройки"),
        secondaryLabel: t("Позже"),
        onPrimary: () => {
          closeDriverModal();
          Linking.openSettings().catch(() => {});
        },
      });
      return false;
    }

    // "Всегда" only buys orders while the app is closed, and iOS will not grant
    // it from a button - so it is asked for after the driver is already on the
    // line, and a refusal changes nothing about being on it.
    //
    // Android is not asked at all. The tracking task runs as a foreground
    // service the driver starts from this screen, and that needs no background
    // grant - only Google Play's permission review, which costs a week and can
    // be refused. iOS keeps it: Apple has already approved the build.
    if (Platform.OS === 'ios') {
      const currentBackground = await Location.getBackgroundPermissionsAsync();
      if (currentBackground.status !== 'granted' && currentBackground.canAskAgain) {
        const accepted = await confirmLocationDisclosure();
        if (accepted) {
          await Location.requestBackgroundPermissionsAsync().catch(() => {});
        }
      }
    }

    return true;
  }, [closeDriverModal, confirmLocationDisclosure, openDriverModal]);

  const openProfileActionModal = useCallback(
    (title: string, message: string) => {
      openDriverModal({
        title,
        message,
        primaryLabel: t("Открыть профиль"),
        secondaryLabel: t("Позже"),
        onPrimary: () => navigation.navigate('DriverProfile'),
      });
    },
    [navigation, openDriverModal],
  );

  // Taxi and intercity need the car on file before the first shift; send a
  // new driver straight to that form instead of letting the server refuse.
  const needsCar = Boolean(
    profile?.id &&
      profile.driverMode !== 'COURIER' &&
      !(profile.car?.make && profile.car?.model && profile.car?.color && profile.car?.plateNumber),
  );

  const toggleOnline = useCallback(
    async (value: boolean) => {
      if (value && needsCar) {
        navigation.navigate('DriverDocuments', { focus: 'car' });
        return;
      }
      if (value) {
        const hasPermissions = await ensureLocationPermissions();
        if (!hasPermissions) {
          setIsOnline(false);
          return;
        }

        // Set once the server has the driver on the line, so a failure after
        // that (no GPS fix, say) takes them off again instead of leaving them
        // getting orders the app says they are not taking.
        let serverOnline = false;
        try {
          const auth = await loadAuth();
          if (auth?.accessToken) {
            setAuthToken(auth.accessToken);
          }
          await apiClient.post('/drivers/status', { isOnline: true });
          serverOnline = true;
          // On iOS, without "Всегда" the background task cannot start, and
          // trying would throw and take the driver off the line over something
          // optional. Android starts it from the foreground service instead.
          const backgroundGranted =
            Platform.OS === 'android' ||
            (await Location.getBackgroundPermissionsAsync()).status === 'granted';
          if (profile?.driverMode !== 'COURIER' && backgroundGranted) {
            await startDriverBackgroundTracking();
          }
          const [profileRes, currentPosition] = await Promise.all([
            apiClient.get('/drivers/profile'),
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(
              () => {
                throw new Error(NO_LOCATION);
              },
            ),
          ]);

          const nextLocation = {
            lat: currentPosition.coords.latitude,
            lng: currentPosition.coords.longitude,
          };

          setProfile(profileRes.data);
          setLocation(nextLocation);
          if (profileRes.data?.driverMode === 'COURIER') {
            setCourierLocation(nextLocation);
            await sendCourierLocationUpdate(nextLocation, { force: true });
          } else {
            await sendDriverLocationUpdate(nextLocation, { force: true });
          }
          mapRef.current?.animateToRegion(
            {
              latitude: nextLocation.lat,
              longitude: nextLocation.lng,
              latitudeDelta: 0.007,
              longitudeDelta: 0.007,
            },
            350,
          );
          setIsOnline(true);
        } catch (e: any) {
          if (serverOnline) {
            apiClient.post('/drivers/status', { isOnline: false }).catch(() => {});
          }
          let errorMessage =
            e?.message === NO_LOCATION
              ? t("Не удалось определить, где вы. Включите геолокацию и попробуйте ещё раз.")
              : e?.response?.data?.message || t("Не удалось выйти на линию");
          if (e?.response?.status === 401) {
            errorMessage = 'Сессия устарела. Откройте приложение заново или войдите ещё раз.';
          }
          if (errorMessage.includes('не одобрен') || errorMessage.includes('одобрение профиля')) {
            errorMessage = 'Аккаунт ещё не одобрен. Откройте профиль и проверьте документы.';
          } else if (errorMessage.includes('автомобиле') || errorMessage.includes('автомобиль')) {
            errorMessage = 'Заполните автомобиль в профиле, чтобы выйти на линию.';
          } else if (
            errorMessage.includes('удостоверения') ||
            errorMessage.includes('водительское удостоверение') ||
            errorMessage.includes('СТС')
          ) {
            errorMessage = 'Загрузите документы в профиле и дождитесь проверки.';
          } else if (errorMessage.toLowerCase().includes('баланс')) {
            errorMessage = 'Баланс пустой. Пополните баланс, чтобы выйти на линию.';
          }

          await stopDriverBackgroundTracking().catch(() => {});
          setIsOnline(false);
          if (errorMessage.toLowerCase().includes('баланс')) {
            openDriverModal({
              title: t("Нужен баланс"),
              message: errorMessage,
              primaryLabel: t("Открыть баланс"),
              secondaryLabel: t("Позже"),
              onPrimary: () => navigation.navigate('DriverBalance'),
            });
          } else if (errorMessage.startsWith('Заполните автомобиль')) {
            openDriverModal({
              title: t("Добавьте машину"),
              message: errorMessage,
              primaryLabel: t("Добавить машину"),
              secondaryLabel: t("Позже"),
              onPrimary: () => navigation.navigate('DriverDocuments', { focus: 'car' }),
            });
          } else if (e?.message === NO_LOCATION || !e?.response) {
            openDriverModal({
              title: t("Не удалось выйти на линию"),
              message: errorMessage,
              primaryLabel: t("Понятно"),
            });
          } else {
            openProfileActionModal(t("Профиль не готов"), errorMessage);
          }
        }
        return;
      }

      setIsOnline(false);
      setIncomingOffer(null);
      resetDriverLocationTrackingState();
      resetCourierLocationTrackingState();
      try {
        await Promise.allSettled([
          profile?.driverMode === 'COURIER'
            ? apiClient.post('/couriers/status', { isOnline: false })
            : apiClient.post('/drivers/status', { isOnline: false }),
          stopDriverBackgroundTracking(),
        ]);
      } catch {
        // Ignore offline cleanup errors.
      }
    },
    [
      ensureLocationPermissions,
      navigation,
      needsCar,
      openDriverModal,
      openProfileActionModal,
      profile?.driverMode,
    ],
  );

  const handleLogout = useCallback(async () => {
    if (isOnline) {
      resetDriverLocationTrackingState();
      resetCourierLocationTrackingState();
      await Promise.allSettled([
        profile?.driverMode === 'COURIER'
          ? apiClient.post('/couriers/status', { isOnline: false })
          : apiClient.post('/drivers/status', { isOnline: false }),
        stopDriverBackgroundTracking(),
      ]);
    }

    await logout();
    navigation.replace('Login');
  }, [isOnline, navigation, profile?.driverMode]);

  const switchDriverMode = useCallback(
    async (driverMode: 'TAXI' | 'COURIER' | 'INTERCITY') => {
      try {
        if (currentRideId || currentCourierOrder || currentIntercityTrip) {
          openDriverModal({
            title: t("Активный заказ"),
            message: t("Сначала завершите текущий активный заказ или рейс."),
            primaryLabel: t("Понятно"),
          });
          return;
        }
        // Two round trips stood between the tap and the tab moving, so the
        // panel looked frozen on a slow connection. Move it now, and put it
        // back only if the server refuses.
        if (switchingModeRef.current) {
          return;
        }
        switchingModeRef.current = true;
        const previousMode = profile?.driverMode;
        setProfile((prev: any) => (prev ? { ...prev, driverMode } : prev));
        if (driverMode === 'INTERCITY') {
          setIncomingOffer(null);
          setCurrentRideId(null);
        }
        if (driverMode !== 'COURIER') {
          setCurrentCourierOrder(null);
          setAvailableCourierOrders([]);
        }
        try {
          const response = await apiClient.post('/drivers/mode', { driverMode });
          setProfile(response.data);
          await loadDriverShell(true);
        } catch (error) {
          setProfile((prev: any) => (prev ? { ...prev, driverMode: previousMode } : prev));
          throw error;
        } finally {
          switchingModeRef.current = false;
        }
      } catch (error: any) {
        const message = error?.response?.data?.message || t("Не удалось переключить режим");
        openDriverModal({
          title: t("Ошибка"),
          message: Array.isArray(message) ? message.join(', ') : message,
          primaryLabel: t("Понятно"),
        });
      }
    },
    [
      currentCourierOrder,
      currentIntercityTrip,
      currentRideId,
      loadDriverShell,
      openDriverModal,
      profile?.driverMode,
    ],
  );

  const openIntercityHub = useCallback(async () => {
    try {
      if (currentRideId || currentCourierOrder) {
        openDriverModal({
          title: t("Активный заказ"),
          message: t("Сначала завершите текущую поездку или доставку."),
          primaryLabel: t("Понятно"),
        });
        return;
      }

      if (profile?.driverMode !== 'INTERCITY') {
        const response = await apiClient.post('/drivers/mode', { driverMode: 'INTERCITY' });
        setProfile(response.data);
      }

      await loadDriverShell(true);
      navigation.navigate('IntercityRequests');
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось открыть межгород");
      openDriverModal({
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
        primaryLabel: t("Понятно"),
      });
    }
  }, [
    currentCourierOrder,
    currentRideId,
    loadDriverShell,
    navigation,
    openDriverModal,
    profile?.driverMode,
  ]);

  const callPhone = useCallback(async (phone?: string | null) => {
    if (!phone) {
      return;
    }

    const telUrl = `tel:${phone}`;
    const canOpen = await Linking.canOpenURL(telUrl);
    if (!canOpen) {
      openDriverModal({
        title: t("Не удалось позвонить"),
        message: t("Телефонное приложение недоступно на этом устройстве."),
        primaryLabel: t("Понятно"),
      });
      return;
    }

    await Linking.openURL(telUrl);
  }, [openDriverModal]);

  const acceptRide = useCallback(
    async (rideId: string) => {
      try {
        await apiClient.post(`/rides/${rideId}/accept`);
        setIncomingOffer(null);
        const rideRes = await apiClient.get(`/rides/${rideId}`).catch(() => ({ data: null }));
        setCurrentRideId(rideId);
        setCurrentRide(rideRes.data ?? null);
      } catch {
        openDriverModal({
          title: t("Ошибка"),
          message: t("Не удалось принять заказ"),
          primaryLabel: t("Понятно"),
        });
      }
    },
    [openDriverModal],
  );

  const rejectRide = useCallback(async (rideId: string) => {
    try {
      await apiClient.post(`/rides/${rideId}/reject`);
    } catch {
      // Ignore reject errors to keep offer sheet responsive.
    }
    setIncomingOffer(null);
  }, []);

  const acceptCourierOrder = useCallback(
    async (orderId: string) => {
      try {
        await apiClient.post(`/courier-orders/${orderId}/accept`);
        await loadDriverShell(true);
      } catch (error: any) {
        const message = error?.response?.data?.message || t("Не удалось принять доставку");
        openDriverModal({
          title: t("Ошибка"),
          message: Array.isArray(message) ? message.join(', ') : message,
          primaryLabel: t("Понятно"),
        });
      }
    },
    [loadDriverShell, openDriverModal],
  );

  const updateRideStatus = useCallback(
    async (status: string) => {
      if (!currentRideId) {
        return;
      }

      try {
        await apiClient.post(`/rides/${currentRideId}/status`, { status });
        const rideRes = await apiClient.get(`/rides/${currentRideId}`).catch(() => ({ data: null }));
        setCurrentRide(rideRes.data ?? null);
      } catch (error: any) {
        const message = error?.response?.data?.message || t("Не удалось обновить статус поездки");
        openDriverModal({
          title: t("Ошибка"),
          message: Array.isArray(message) ? message.join(', ') : message,
          primaryLabel: t("Понятно"),
        });
      }
    },
    [currentRideId, openDriverModal],
  );

  const completeRide = useCallback(async () => {
    if (!currentRideId) {
      return;
    }

    try {
      await apiClient.post(`/rides/${currentRideId}/complete`, {});
      setCurrentRideId(null);
      setCurrentRide(null);
      await loadDriverShell(true);
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось завершить поездку");
      openDriverModal({
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
        primaryLabel: t("Понятно"),
      });
    }
  }, [currentRideId, loadDriverShell, openDriverModal]);

  const cancelRide = useCallback(() => {
    if (!currentRideId) {
      return;
    }

    openDriverModal({
      title: t("Отменить заказ?"),
      message: t("Заказ будет снят, а пассажир увидит отмену."),
      primaryLabel: t("Отменить заказ"),
      secondaryLabel: t("Назад"),
      primaryVariant: 'danger',
      onPrimary: async () => {
        try {
          await apiClient.post(`/rides/${currentRideId}/status`, { status: 'CANCELED' });
          setCurrentRideId(null);
          setCurrentRide(null);
          await loadDriverShell(true);
        } catch (error: any) {
          const message = error?.response?.data?.message || t("Не удалось отменить заказ");
          openDriverModal({
            title: t("Ошибка"),
            message: Array.isArray(message) ? message.join(', ') : message,
            primaryLabel: t("Понятно"),
          });
        }
      },
    });
  }, [currentRideId, loadDriverShell, openDriverModal]);

  const updateCourierStatus = useCallback(
    async (status: string) => {
      if (!currentCourierOrder?.id) {
        return;
      }

      try {
        await apiClient.post(`/courier-orders/${currentCourierOrder.id}/status`, { status });
        if (status === 'DELIVERED') {
          setCurrentCourierOrder(null);
        }
        await loadDriverShell(true);
      } catch (error: any) {
        const message = error?.response?.data?.message || t("Не удалось обновить статус доставки");
        openDriverModal({
          title: t("Ошибка"),
          message: Array.isArray(message) ? message.join(', ') : message,
          primaryLabel: t("Понятно"),
        });
      }
    },
    [currentCourierOrder?.id, loadDriverShell, openDriverModal],
  );

  useEffect(() => {
    let socket: ReturnType<typeof createRidesSocket> | null = null;
    let mounted = true;

    if (!isOnline || profile?.driverMode !== 'TAXI') {
      setCurrentRideId(null);
      setIncomingOffer(null);
      setSocketState('disconnected');
      return;
    }

    const init = async () => {
      try {
        const auth = await loadAuth();
        if (!mounted || !auth?.accessToken) {
          return;
        }

        socket = createRidesSocket(auth.accessToken);
        ridesSocketRef.current = socket;
        // Rooms live on the connection, so a reconnect drops the chat room and
        // it has to be claimed again.
        const handleConnect = () => {
          if (!mounted) {
            return;
          }
          setSocketState('connected');
          joinRideChatRoom(currentRideIdRef.current);
          // Anything offered while the socket was down is still waiting on
          // the server; pick it up rather than let it time out unseen.
          if (!currentRideIdRef.current) {
            apiClient
              .get('/rides/offer/current')
              .then((res) => {
                if (mounted && res.data?.id) {
                  setIncomingOffer((current) => current ?? res.data);
                }
              })
              .catch(() => null);
          }
        };
        const handleDisconnect = () => mounted && setSocketState('disconnected');
        const handleConnectError = () => mounted && setSocketState('reconnecting');
        const handleReconnectAttempt = () => mounted && setSocketState('reconnecting');
        const handleReconnect = () => mounted && setSocketState('connected');

        socket.on('connect', handleConnect);
        socket.on('disconnect', handleDisconnect);
        socket.on('connect_error', handleConnectError);
        socket.io?.on?.('reconnect_attempt', handleReconnectAttempt);
        socket.io?.on?.('reconnect', handleReconnect);

        socket.on('ride:offer', (ride: RideOffer) => {
          if (!mounted || !isOnline) {
            apiClient.post(`/rides/${ride.id}/reject`).catch(() => {});
            return;
          }

          setIncomingOffer(ride);
          // The offer card lives on this screen. A driver on the line who is
          // looking at the balance or documents would only hear the ring, so
          // bring the card into view.
          if (!navigation.isFocused()) {
            navigation.navigate('DriverHome');
          }
        });

        socket.on('ride:created', (ride: { id: string }) => {
          if (mounted) {
            setCurrentRideId(ride.id);
          }
        });

        socket.on('ride:updated', (ride: { id: string; status: string }) => {
          if (!mounted) {
            return;
          }

          if (ride.status === 'CANCELED') {
            if (incomingOfferIdRef.current === ride.id) {
              setIncomingOffer(null);
              openDriverModal({
                title: t("Заказ отменен"),
                message: t("Пассажир отменил заказ."),
                primaryLabel: t("Понятно"),
              });
            }
            setCurrentRideId(null);
            setCurrentRide(null);
            return;
          }

          if (ride.status === 'COMPLETED') {
            setCurrentRideId(null);
            setCurrentRide(null);
            setIncomingOffer(null);
            setIsOnline(true);
            return;
          }

          setCurrentRideId(ride.id);
          apiClient.get(`/rides/${ride.id}`).then((res) => setCurrentRide(res.data)).catch(() => null);
        });

        return () => {
          socket?.off('connect', handleConnect);
          socket?.off('disconnect', handleDisconnect);
          socket?.off('connect_error', handleConnectError);
          socket?.io?.off?.('reconnect_attempt', handleReconnectAttempt);
          socket?.io?.off?.('reconnect', handleReconnect);
        };
      } catch {
        if (mounted) {
          setSocketState('disconnected');
        }
      }
    };

    let cleanupListeners: (() => void) | undefined;
    init().then((cleanup) => {
      cleanupListeners = cleanup;
    }).catch(() => null);

    return () => {
      mounted = false;
      cleanupListeners?.();
      ridesSocketRef.current = null;
      socket?.disconnect();
    };
  }, [isOnline, joinRideChatRoom, navigation, openDriverModal, profile?.driverMode]);

  useEffect(() => {
    let socket: ReturnType<typeof createCourierOrdersSocket> | null = null;
    let mounted = true;

    if (!isOnline || profile?.driverMode !== 'COURIER') {
      return;
    }

    const init = async () => {
      const auth = await loadAuth();
      if (!mounted || !auth?.accessToken) {
        return;
      }

      socket = createCourierOrdersSocket(auth.accessToken);
      const handleConnect = () => mounted && setSocketState('connected');
      const handleDisconnect = () => mounted && setSocketState('disconnected');
      const handleConnectError = () => mounted && setSocketState('reconnecting');

      socket.on('connect', handleConnect);
      socket.on('disconnect', handleDisconnect);
      socket.on('connect_error', handleConnectError);

      socket.on('courier-order:offer', (order: any) => {
        if (!mounted) {
          return;
        }
        setAvailableCourierOrders((prev) => {
          const next = [order, ...prev.filter((item) => item.id !== order.id)];
          return next.slice(0, 5);
        });
      });

      socket.on('courier-order:updated', (order: any) => {
        if (!mounted) {
          return;
        }
        setCurrentCourierOrder((current: any) => (current?.id === order.id || order.courier?.userId ? order : current));
        setAvailableCourierOrders((prev) => prev.filter((item) => item.id !== order.id));
        if (order.status === 'DELIVERED' || order.status === 'CANCELED') {
          setCurrentCourierOrder(null);
        }
      });

      return () => {
        socket?.off('connect', handleConnect);
        socket?.off('disconnect', handleDisconnect);
        socket?.off('connect_error', handleConnectError);
      };
    };

    let cleanupListeners: (() => void) | undefined;
    init().then((cleanup) => {
      cleanupListeners = cleanup;
    }).catch(() => null);

    return () => {
      mounted = false;
      cleanupListeners?.();
      socket?.disconnect();
    };
  }, [isOnline, profile?.driverMode]);

  const currentModeIsCourier = profile?.driverMode === 'COURIER' && profile?.supportsCourier;
  const activeLocation = currentModeIsCourier ? courierLocation ?? location : location;

  const routeCoordinates = useMemo(() => {
    if (currentModeIsCourier) {
      const previewOrder = currentCourierOrder ?? availableCourierOrders[0];
      if (!previewOrder) {
        return [];
      }

      const destination =
        previewOrder.status === 'TO_RECIPIENT' || previewOrder.status === 'PICKED_UP' || previewOrder.status === 'DELIVERING'
          ? { lat: previewOrder.dropoffLat, lng: previewOrder.dropoffLng }
          : { lat: previewOrder.pickupLat, lng: previewOrder.pickupLng };

      const origin = courierLocation ?? location;

      return buildRouteCoordinates({
        fromLat: origin?.lat,
        fromLng: origin?.lng,
        toLat: destination.lat,
        toLng: destination.lng,
      });
    }

    if (currentRide) {
      return buildRouteCoordinates({
        fromLat:
          currentRide.status === 'ON_THE_WAY' || currentRide.status === 'DRIVER_ASSIGNED' || currentRide.status === 'DRIVER_ARRIVED'
            ? location?.lat
            : currentRide.fromLat,
        fromLng:
          currentRide.status === 'ON_THE_WAY' || currentRide.status === 'DRIVER_ASSIGNED' || currentRide.status === 'DRIVER_ARRIVED'
            ? location?.lng
            : currentRide.fromLng,
        stops:
          currentRide.status === 'IN_PROGRESS'
            ? (currentRide.stops ?? []).filter((stop: any) => typeof stop.lat === 'number' && typeof stop.lng === 'number')
            : [],
        toLat:
          currentRide.status === 'ON_THE_WAY' || currentRide.status === 'DRIVER_ASSIGNED' || currentRide.status === 'DRIVER_ARRIVED'
            ? currentRide.fromLat
            : currentRide.toLat,
        toLng:
          currentRide.status === 'ON_THE_WAY' || currentRide.status === 'DRIVER_ASSIGNED' || currentRide.status === 'DRIVER_ARRIVED'
            ? currentRide.fromLng
            : currentRide.toLng,
      });
    }

    return incomingOffer
      ? buildRouteCoordinates({
          fromLat: incomingOffer.fromLat,
          fromLng: incomingOffer.fromLng,
          stops: incomingOffer.stops ?? [],
          toLat: incomingOffer.toLat,
          toLng: incomingOffer.toLng,
        })
      : [];
  }, [availableCourierOrders, courierLocation, currentCourierOrder, currentModeIsCourier, currentRide, incomingOffer, location]);

  const renderedRouteCoordinates = useMemo(() => {
    if (currentModeIsCourier && currentCourierOrder) {
      return courierRoute.length > 0 ? courierRoute : routeCoordinates;
    }

    if (!currentModeIsCourier && currentRide) {
      return driverRoute.length > 0 ? driverRoute : routeCoordinates;
    }

    return routeCoordinates;
  }, [courierRoute, currentCourierOrder, currentModeIsCourier, currentRide, driverRoute, routeCoordinates]);

  // Include the road bends as well as the original stops, even if the
  // route starts at the driver's current position.
  const tripBounds = useMemo(() => {
    if (currentModeIsCourier) return undefined;
    if (incomingOffer) return routeCoordinates;
    if (currentRide?.status === 'IN_PROGRESS') return routeCoordinates.concat(driverRoute);
    return undefined;
  }, [currentModeIsCourier, incomingOffer, currentRide?.status, routeCoordinates, driverRoute]);

  const mapRegion = useMemo(() => {
    const points = [
      ...renderedRouteCoordinates,
      ...(activeLocation ? [{ latitude: activeLocation.lat, longitude: activeLocation.lng }] : []),
    ];

    return buildRegion(points, {
      latitude: activeLocation?.lat ?? DEFAULT_LOCATION.lat,
      longitude: activeLocation?.lng ?? DEFAULT_LOCATION.lng,
    });
  }, [activeLocation, renderedRouteCoordinates]);

  const recenterMap = useCallback(() => {
    if (!activeLocation) {
      return;
    }

    mapRef.current?.animateToRegion(
      {
        latitude: activeLocation.lat,
        longitude: activeLocation.lng,
        latitudeDelta: 0.007,
        longitudeDelta: 0.007,
      },
      300,
    );
  }, [activeLocation]);

  const handleUserLocationChange = useCallback((coordinate: { latitude: number; longitude: number }) => {
    // Before the location permission is granted the map still reports a
    // position, and it reports it as 0, 0 - a point in the Atlantic. Taken at
    // face value it moved the driver's marker and the recenter button there.
    if (
      !coordinate ||
      !Number.isFinite(coordinate.latitude) ||
      !Number.isFinite(coordinate.longitude) ||
      (coordinate.latitude === 0 && coordinate.longitude === 0)
    ) {
      return;
    }

    const nextLocation = {
      lat: coordinate.latitude,
      lng: coordinate.longitude,
    };

    // Standing still, GPS jitter still reports a new point every second;
    // keeping the old one lets React skip re-rendering the whole screen.
    const keepIfStill = (previous: { lat: number; lng: number } | null) =>
      previous && distanceMeters(previous, nextLocation) < LOCATION_JITTER_METERS
        ? previous
        : nextLocation;
    setLocation(keepIfStill);
    setCourierLocation(keepIfStill);
    if (isOnline && isFocused && profile?.driverMode !== 'COURIER') {
      sendDriverLocationUpdate(nextLocation).catch(() => {});
    }
    if (isOnline && isFocused && profile?.driverMode === 'COURIER') {
      sendCourierLocationUpdate(nextLocation).catch(() => {});
    }
  }, [isFocused, isOnline, profile?.driverMode]);

  // Tracking outlives the app, and the server can end a shift by itself (the
  // phone was offline, documents expired). Off the line it must never run.
  useEffect(() => {
    if (profileReady && !isOnline) {
      stopDriverBackgroundTracking().catch(() => {});
    }
  }, [isOnline, profileReady]);

  // The Google map used to report the driver's position itself; MapLibre
  // does not, so the position comes straight from expo-location at the same
  // pace: every few seconds on a trip, every 15 s while waiting for orders.
  const handleUserLocationChangeRef = useRef(handleUserLocationChange);
  handleUserLocationChangeRef.current = handleUserLocationChange;
  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const permission = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (!permission?.granted || cancelled) {
        return;
      }
      const interval = hasActiveTrip ? TRIP_LOCATION_INTERVAL_MS : IDLE_LOCATION_INTERVAL_MS;
      const watch = await Location.watchPositionAsync(
        {
          accuracy: hasActiveTrip ? Location.Accuracy.High : Location.Accuracy.Balanced,
          timeInterval: interval,
          distanceInterval: hasActiveTrip ? TRIP_LOCATION_DISTANCE_METERS : IDLE_LOCATION_DISTANCE_METERS,
        },
        (position) => handleUserLocationChangeRef.current(position.coords),
      ).catch(() => null);
      if (cancelled) {
        watch?.remove();
      } else {
        subscription = watch;
      }
    })();
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [hasActiveTrip, isOnline]);

  useEffect(() => {
    const order = currentCourierOrder;
    if (!order) {
      setCourierRoute([]);
      return;
    }

    const origin = courierRouteLocation;
    const destination =
      order.status === 'TO_RECIPIENT' || order.status === 'PICKED_UP' || order.status === 'DELIVERING'
        ? { lat: order.dropoffLat, lng: order.dropoffLng }
        : { lat: order.pickupLat, lng: order.pickupLng };

    if (!origin || !destination?.lat || !destination?.lng) {
      setCourierRoute(
        buildRouteCoordinates({
          fromLat: origin?.lat,
          fromLng: origin?.lng,
          toLat: destination?.lat,
          toLng: destination?.lng,
        }),
      );
      return;
    }

    getGoogleDirections({
      origin,
      destination,
    })
      .then((result) => setCourierRoute(result.coordinates))
      .catch(() =>
        setCourierRoute(
          buildRouteCoordinates({
            fromLat: origin.lat,
            fromLng: origin.lng,
            toLat: destination.lat,
            toLng: destination.lng,
          }),
        ),
      );
  }, [courierRouteLocation, currentCourierOrder]);

  useEffect(() => {
    if (!currentRide) {
      setDriverRoute([]);
      return;
    }

    const timeoutId = setTimeout(() => {
      resolveRideRoute({
        status: currentRide.status,
        fromCoord: currentRide.fromLat && currentRide.fromLng ? { lat: currentRide.fromLat, lng: currentRide.fromLng } : null,
        toCoord: currentRide.toLat && currentRide.toLng ? { lat: currentRide.toLat, lng: currentRide.toLng } : null,
        driverCoord: routeLocation,
        stops: (currentRide.stops ?? [])
          .filter((stop: any) => typeof stop.lat === 'number' && typeof stop.lng === 'number')
          .map((stop: any) => ({
            address: stop.address,
            lat: stop.lat,
            lng: stop.lng,
          })),
      })
        .then((result) => setDriverRoute(result.coordinates))
        .catch(() => setDriverRoute(routeCoordinates));
    }, 250);

    return () => clearTimeout(timeoutId);
  }, [currentRide, routeLocation, routeCoordinates]);

  if (!profileReady || !profile) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.text} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle={currentScheme() === "light" ? "dark-content" : "light-content"} />

      <AppMap
        ref={mapRef}
        initialRegion={mapRegion}
        fitCoordinates={tripBounds}
        fitId={incomingOffer?.id ?? (currentRide ? `${currentRide.id}-${driverRoute.length > 2 ? 'road' : 'stops'}` : undefined)}
        fitPadding={{
          top: topInset + 80,
          left: 44,
          right: 44,
          bottom: Math.min(Math.max(statusSheetHeight + 42, insets.bottom + 224), Math.round(screenHeight * 0.65)),
        }}
      >
        <MapRoute
          id="driver-route"
          coordinates={renderedRouteCoordinates}
          color={colors.accent}
          width={5}
        />

        {!currentModeIsCourier && currentRide?.fromLat && currentRide?.fromLng ? (
          <MapPin
            coordinate={{ latitude: currentRide.fromLat, longitude: currentRide.fromLng }}
            color={colors.accent}
          />
        ) : null}

        {!currentModeIsCourier && !currentRide && incomingOffer?.fromLat && incomingOffer?.fromLng && (
          <MapPin
            coordinate={{ latitude: incomingOffer.fromLat, longitude: incomingOffer.fromLng }}
            color={colors.accent}
          />
        )}

        {!currentModeIsCourier && currentRide?.stops?.map((stop: any, index: number) => (
          <MapPin
            key={`${currentRide.id}-stop-${index}`}
            coordinate={{ latitude: stop.lat, longitude: stop.lng }}
            color={colors.foodStrong}
          />
        ))}

        {!currentModeIsCourier && !currentRide && incomingOffer?.stops?.map((stop, index) => (
          <MapPin
            key={`${incomingOffer.id}-stop-${index}`}
            coordinate={{ latitude: stop.lat, longitude: stop.lng }}
            color={colors.foodStrong}
          />
        ))}

        {!currentModeIsCourier && currentRide?.toLat && currentRide?.toLng ? (
          <MapPin
            coordinate={{ latitude: currentRide.toLat, longitude: currentRide.toLng }}
            color={colors.text}
            shape="square"
          />
        ) : null}

        {!currentModeIsCourier && !currentRide && incomingOffer?.toLat && incomingOffer?.toLng && (
          <MapPin
            coordinate={{ latitude: incomingOffer.toLat, longitude: incomingOffer.toLng }}
            color={colors.text}
            shape="square"
          />
        )}

        {currentModeIsCourier && currentCourierOrder?.pickupLat && currentCourierOrder?.pickupLng ? (
          <MapPin
            coordinate={{ latitude: currentCourierOrder.pickupLat, longitude: currentCourierOrder.pickupLng }}
            color={colors.accent}
          />
        ) : null}

        {currentModeIsCourier && currentCourierOrder?.dropoffLat && currentCourierOrder?.dropoffLng ? (
          <MapPin
            coordinate={{ latitude: currentCourierOrder.dropoffLat, longitude: currentCourierOrder.dropoffLng }}
            color={colors.text}
            shape="square"
          />
        ) : null}

        {currentModeIsCourier && !currentCourierOrder
          ? availableCourierOrders.slice(0, 2).map((order) => (
              <MapPin
                key={order.id}
                coordinate={{ latitude: order.pickupLat, longitude: order.pickupLng }}
                color={colors.warning}
              />
            ))
          : null}

        {activeLocation && (
          <MapPin coordinate={{ latitude: activeLocation.lat, longitude: activeLocation.lng }} color={colors.success} />
        )}
      </AppMap>

      {/* Intercity keeps no live connection open, so there is none to lose. */}
      <ConnectionBanner
        visible={isOnline && profile?.driverMode !== 'INTERCITY' && socketState !== 'connected'}
      />

      <TouchableOpacity
        style={[styles.burgerBtn, { top: topInset + 8 }]}
        onPress={() => setIsMenuOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={
          unreadNotificationsCount > 0
            ? t("Меню, непрочитанных уведомлений: {0}", [unreadNotificationsCount])
            : t("Меню")
        }
      >
        <Ionicons name="menu" size={24} color={colors.text} style={styles.iconText} />
        {unreadNotificationsCount > 0 ? (
          <View style={styles.burgerBadge}>
            <Text style={styles.burgerBadgeText}>
              {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <View style={[styles.statusPill, { top: topInset + 8 }]} pointerEvents="none">
        <View style={[styles.statusDot, isOnline && styles.statusDotOnline]} />
        <Text style={styles.statusPillText}>{isOnline ? t("На линии") : t("Офлайн")}</Text>
      </View>

      <TouchableOpacity
        style={[
          styles.recenterBtn,
          { bottom: (statusSheetHeight || Math.max(insets.bottom, 16) + 246) + 16 },
        ]}
        onPress={recenterMap}
        accessibilityRole="button"
        accessibilityLabel={t("Показать моё местоположение")}
      >
        <View style={styles.recenterOuter}>
          <View style={styles.recenterInner} />
        </View>
      </TouchableOpacity>

      {incomingOffer ? (
        <RideOfferSheet
          offer={incomingOffer}
          onHeightChange={setStatusSheetHeight}
          onAccept={acceptRide}
          onReject={rejectRide}
          variant="taxi"
        />
      ) : (
        <DriverStatusSheet
          isOnline={isOnline}
          currentRideId={currentRideId}
          currentRide={currentRide}
          profile={profile}
          metrics={metrics}
          onOpenToday={() => navigation.navigate('RideHistory')}
          onSwitchMode={switchDriverMode}
          onHeightChange={setStatusSheetHeight}
          onToggleOnline={toggleOnline}
          needsCar={needsCar}
          onOpenIntercity={openIntercityHub}
          onOpenFoodDeliveries={() => navigation.navigate('FoodDeliveries')}
          currentCourierOrder={currentCourierOrder}
          availableCourierOrders={currentModeIsCourier ? availableCourierOrders : []}
          onAcceptCourierOrder={acceptCourierOrder}
          onRideStatusChange={updateRideStatus}
          onCompleteRide={completeRide}
          onCancelRide={cancelRide}
          onCallPassenger={() => {
            void callPhone(currentRide?.passenger?.user?.phone);
          }}
          onOpenRideChat={() => {
            if (currentRideId) {
              navigation.navigate('ChatScreen', { rideId: currentRideId });
            }
          }}
          onCourierStatusChange={updateCourierStatus}
          onShowDriverNotice={(title, message) =>
            openDriverModal({
              title,
              message,
              primaryLabel: t("Понятно"),
            })
          }
        />
      )}

      <DriverSideMenu
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        profile={profile}
        unreadNotificationsCount={unreadNotificationsCount}
        unreadMessagesCount={unreadMessagesCount}
        onNavigate={(screen) => {
          setIsMenuOpen(false);
          if (screen === 'Guide') {
            navigation.navigate('Guide', { role: 'DRIVER' });
            return;
          }
          navigation.navigate(screen as never);
        }}
        onLogout={handleLogout}
      />

      <Modal
        visible={driverModal.visible}
        transparent
        animationType="fade"
        onRequestClose={closeDriverModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{driverModal.title}</Text>
            <Text style={styles.modalText}>{driverModal.message}</Text>
            <TouchableOpacity
              style={[
                styles.modalPrimaryButton,
                driverModal.primaryVariant === 'danger' && styles.modalPrimaryButtonDanger,
              ]}
              onPress={() => {
                const action = driverModal.onPrimary;
                closeDriverModal();
                if (action) {
                  void action();
                }
              }}
            >
              <Text
                style={[
                  styles.modalPrimaryButtonText,
                  driverModal.primaryVariant === 'danger' && styles.modalPrimaryButtonTextDanger,
                ]}
              >
                {driverModal.primaryLabel}
              </Text>
            </TouchableOpacity>
            {driverModal.secondaryLabel ? (
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                onPress={() => {
                  const action = driverModal.onSecondary;
                  closeDriverModal();
                  if (action) {
                    void action();
                  }
                }}
              >
                <Text style={styles.modalSecondaryButtonText}>{driverModal.secondaryLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  burgerBtn: {
    position: 'absolute',
    left: 20,
    width: 48,
    height: 48,
    backgroundColor: colors.sheet,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    zIndex: 10,
    elevation: 20,
  },
  burgerBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burgerBadgeText: { color: colors.white, fontSize: 11, fontWeight: '900' },
  statusPill: {
    position: 'absolute',
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.sheet,
    paddingHorizontal: 16,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    zIndex: 10,
    elevation: 20,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.textTertiary,
  },
  statusDotOnline: {
    backgroundColor: colors.successBright,
  },
  statusPillText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(9,9,11,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 8,
  },
  modalText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  modalPrimaryButton: {
    backgroundColor: colors.surfaceInverse,
    borderRadius: 18,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  modalPrimaryButtonText: {
    color: colors.textInverse,
    fontSize: 15,
    fontWeight: '900',
  },
  modalPrimaryButtonDanger: {
    backgroundColor: colors.dangerFill,
  },
  modalPrimaryButtonTextDanger: {
    color: colors.dangerText,
  },
  modalSecondaryButton: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalSecondaryButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  recenterOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recenterInner: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.surfaceInverse,
  },
  recenterBtn: {
    position: 'absolute',
    right: 20,
    width: 50,
    height: 50,
    backgroundColor: colors.surface,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    zIndex: 10,
    elevation: 20,
  },
  modeChip: {
    backgroundColor: colors.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  modeChipActive: {
    backgroundColor: colors.surfaceRaised,
  },
  modeChipActiveBlue: {
    backgroundColor: colors.accentSurface,
    borderColor: colors.accentStrong,
  },
  modeChipActiveCourier: {
    backgroundColor: colors.warningSurface,
    borderColor: colors.warning,
  },
  modeChipText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '800',
  },
  modeChipTextActive: {
    color: colors.text,
  },
  modeButtons: {
    gap: 10,
  },
  intercityTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 12,
  },
  intercityHero: {
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  intercityHeroTitle: {
    color: colors.text,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '900',
    marginBottom: 8,
  },
  intercityHeroText: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  courierTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 12,
  },
  intercityEmpty: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  intercityTripCard: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: 14,
    marginBottom: 10,
  },
  intercityTripRoute: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 4,
  },
  intercityTripMeta: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  courierBottomSheet: {
    maxHeight: '42%',
  },
  bottomSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surfaceSunken,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  handleBar: {
    width: 44,
    height: 5,
    borderRadius: 999,
    backgroundColor: colors.borderStrong,
    alignSelf: 'center',
    marginBottom: 14,
  },
  routeCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: 14,
    gap: 12,
    marginBottom: 14,
  },
  routePoint: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    marginRight: 10,
  },
  routeText: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  courierModeTabs: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
    gap: 6,
    marginBottom: 14,
  },
  courierModeTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 12,
  },
  courierModeTabActive: {
    backgroundColor: colors.surfaceRaised,
  },
  courierModeTabActiveCourier: {
    backgroundColor: colors.warningSurface,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  courierModeTabText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '800',
  },
  courierModeTabTextActive: {
    color: colors.text,
  },
  iconText: { fontSize: 24, color: colors.text },
}));
