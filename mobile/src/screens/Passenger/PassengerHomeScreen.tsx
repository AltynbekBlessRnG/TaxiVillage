import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { showGuideOnce } from '../GuideScreen';
import { Text } from '../../theme/Typography';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Dimensions,
  Keyboard,
  LayoutAnimation,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { drawerTiming } from '../../theme/motion';
import { TouchableOpacity } from '../../components/Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppMapRef } from '../../components/map/AppMap';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient, logout } from '../../api/client';
import { initializeNotifications } from '../../utils/notifications';
import { buildRegion, buildRouteCoordinates, toMapPoint } from '../../utils/map';
import { resolveAddressForPoint } from '../../api/places';
import { DEFAULT_LOCATION } from '../../utils/defaultRegion';
import { ConnectionBanner } from '../../components/ConnectionBanner';
import { useServerDown } from '../../api/serverStatus';
import { resolveRideRoute } from '../../utils/rideRoute';
import { saveRecentAddress } from '../../storage/recentAddresses';
import { PassengerMapScene } from './home/PassengerMapScene';
import { PassengerIdleOverlay } from './home/PassengerIdleOverlay';
import { PassengerSheetHost } from './home/PassengerSheetHost';
import { PassengerSideDrawer } from './home/PassengerSideDrawer';
import { usePassengerHomeController } from './home/usePassengerHomeController';
import { useRideQuote } from './home/useRideQuote';
import { usePassengerLocation } from './home/usePassengerLocation';
import { usePassengerRideState } from './home/usePassengerRideState';
import { usePassengerCourierState } from './home/usePassengerCourierState';
import {
  usePassengerFlowStore,
  type PassengerScreenState,
} from './home/usePassengerFlowStore';
import { useNotificationsInbox } from '../../hooks/useNotificationsInbox';
import { useMessagesSummary } from '../../hooks/useMessagesSummary';
import { useThreadUnread } from '../../hooks/useThreadUnread';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { colors, currentScheme, themed } from '../../theme/colors';
import { RideCompletionModal } from '../../components/RideCompletionModal';
import { BottomSheetScreen } from '../../components/BottomSheetScreen';
import { FoodHomeScreen } from './FoodHomeScreen';
import { CargoHomeScreen } from '../Cargo/CargoHomeScreen';
import { IntercityHomeScreen } from './IntercityHomeScreen';
import { t } from '../../i18n';

const { width } = Dimensions.get('window');

type Props = NativeStackScreenProps<RootStackParamList, 'PassengerHome'>;

const hasValidCoordinates = (coords?: { lat: number; lng: number } | null) =>
  !!coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng) && !(coords.lat === 0 && coords.lng === 0);

export const PassengerHomeScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const serverDown = useServerDown();
  const {
    screenState,
    setScreenState,
    activeService,
    setActiveService,
    fromAddress,
    setFromAddress,
    toAddress,
    setToAddress,
    fromCoord,
    setFromCoord,
    toCoord,
    setToCoord,
    fromLocationPrecision,
    setFromLocationPrecision,
    toLocationPrecision,
    setToLocationPrecision,
    offeredPrice,
    setOfferedPrice,
    comment,
    setComment,
    stops,
    setStops,
    isStopSelectionMode,
    setIsStopSelectionMode,
    showSearchingDetails,
    setShowSearchingDetails,
    mapPickTarget,
    setMapPickTarget,
    searchMode,
    setSearchMode,
    searchInitialField,
    setSearchInitialField,
    displayRoute,
    setDisplayRoute,
    courierItemDescription,
    setCourierItemDescription,
    courierPackageWeight,
    setCourierPackageWeight,
    courierPackageSize,
    setCourierPackageSize,
    resetTaxiDraft,
    resetCourierDraft,
  } = usePassengerFlowStore();
  const [loading, setLoading] = useState(false);
  const [nearbyDrivers, setNearbyDrivers] = useState<Array<{ id: string; lat: number; lng: number; fullName: string }>>([]);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [serviceSheet, setServiceSheet] = useState<'food' | 'intercity' | 'cargo' | null>(null);
  // Putting the sheet away is going back to the map, so taxi is selected again.
  const closeServiceSheet = useCallback(() => {
    setServiceSheet(null);
    setActiveService('Такси');
  }, [setActiveService]);
  // The cross on a step inside food or intercity comes back here with this.
  const closeSheetRequested = route.params?.closeServiceSheet;
  // The first time here in this role, walk the person through the app.
  useEffect(() => {
    void showGuideOnce((screen, params) => navigation.navigate(screen, params), 'PASSENGER');
  }, [navigation]);

  useEffect(() => {
    if (closeSheetRequested) {
      closeServiceSheet();
      navigation.setParams({ closeServiceSheet: undefined });
    }
  }, [closeSheetRequested, closeServiceSheet, navigation]);
  const { unreadCount: unreadNotificationsCount } = useNotificationsInbox();
  const { unreadCount: unreadMessagesCount, refresh: refreshMessagesSummary } = useMessagesSummary({ autoRefresh: false });
  const { rideUnreadById, refresh: refreshThreadUnread } = useThreadUnread({ autoRefresh: false });

  const sideMenuAnim = useRef(new Animated.Value(-width)).current;
  const reduceMotion = useReduceMotion();
  const menuBackdropOpacity = useRef(new Animated.Value(0)).current;
  const mapRef = useRef<AppMapRef>(null);

  const updateAddress = useCallback(async (lat: number, lng: number, field: 'from' | 'to') => {
    try {
      const formatted = await resolveAddressForPoint(lat, lng);

      if (field === 'from') {
        setFromAddress(formatted);
        setFromCoord({ lat, lng });
        setFromLocationPrecision('EXACT');
      } else {
        setToAddress(formatted);
        setToCoord({ lat, lng });
        setToLocationPrecision('EXACT');
      }

      await saveRecentAddress(formatted, lat, lng);
    } catch (error) {
      console.log(error);
    }
  }, [
    setFromAddress,
    setFromCoord,
    setFromLocationPrecision,
    setToAddress,
    setToCoord,
    setToLocationPrecision,
  ]);

  const changeState = useCallback((newState: PassengerScreenState) => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }

    setScreenState(newState);
    Keyboard.dismiss();
  }, [reduceMotion, setScreenState]);

  const {
    locateNow,
    userProfile,
    refreshProfile,
    profileReady,
    userLocation,
    mapCenter,
    setMapCenter,
  } = usePassengerLocation({
    onResolvedCurrentLocation: async (coords) => {
      setFromCoord(coords);
      setFromLocationPrecision('EXACT');
      await updateAddress(coords.lat, coords.lng, 'from');
      mapRef.current?.animateToRegion(
        {
          latitude: coords.lat,
          longitude: coords.lng,
          latitudeDelta: 0.007,
          longitudeDelta: 0.007,
        },
        300,
      );
    },
  });

  const handleRideReturnedToIdle = useCallback((status: 'CANCELED' | 'COMPLETED') => {
    if (status === 'COMPLETED') {
      resetTaxiDraft();
      if (userLocation) void locateNow();
    }
    setShowSearchingDetails(false);
    changeState('IDLE');
  }, [changeState, locateNow, resetTaxiDraft, setShowSearchingDetails, userLocation]);

  const handleCourierReturnedToIdle = useCallback(() => {
    setShowSearchingDetails(false);
    changeState('IDLE');
  }, [changeState, setShowSearchingDetails]);

  const {
    currentRideId,
    setCurrentRideId,
    activeRideId,
    setActiveRideId,
    activeRide,
    driverLocation,
    activeRideRoute,
    etaSeconds,
    socketState,
    incomingChatToast,
    setIncomingChatToast,
    refreshActiveRide,
    finishedRide,
    setFinishedRide,
  } = usePassengerRideState({
    onBecameActive: () => changeState('SEARCHING'),
    onReturnedToIdle: handleRideReturnedToIdle,
  });

  const {
    activeCourierOrderId,
    setActiveCourierOrderId,
    activeCourierOrder,
    setActiveCourierOrder,
    courierLocation,
    activeCourierRoute,
    refreshActiveCourierOrder,
    clearCourierState,
  } = usePassengerCourierState({
    onBecameActive: () => changeState('SEARCHING'),
    onReturnedToIdle: handleCourierReturnedToIdle,
    onForceCourierMode: () => setActiveService('Курьер'),
  });

  const routeCoordinates = useMemo(
    () =>
      buildRouteCoordinates({
        fromLat: fromCoord?.lat,
        fromLng: fromCoord?.lng,
        stops,
        toLat: toCoord?.lat,
        toLng: toCoord?.lng,
      }),
    [fromCoord, stops, toCoord],
  );

  useEffect(() => {
    if (!hasValidCoordinates(fromCoord) || !hasValidCoordinates(toCoord)) {
      setDisplayRoute(routeCoordinates);
      return;
    }

    let cancelled = false;
    const timeoutId = setTimeout(() => {
      resolveRideRoute({
        status: 'SEARCHING_DRIVER',
        fromCoord,
        toCoord,
        stops,
      })
        .then((result) => {
          if (!cancelled) setDisplayRoute(result.coordinates.length > 0 ? result.coordinates : routeCoordinates);
        })
        .catch(() => {
          if (!cancelled) setDisplayRoute(routeCoordinates);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [fromCoord, routeCoordinates, setDisplayRoute, stops, toCoord]);

  useEffect(() => {
    initializeNotifications().catch(() => {});
  }, []);

  useEffect(() => {
    if (!incomingChatToast) {
      return;
    }

    const timeoutId = setTimeout(() => {
      setIncomingChatToast(null);
    }, 4000);

    return () => clearTimeout(timeoutId);
  }, [incomingChatToast, setIncomingChatToast]);

  useEffect(() => {
    // On open and on every return to this screen: a ride or delivery already
    // under way is shown as such. Before, the map drew the driver while the
    // sheet still offered «Куда едем?», so after a restart the passenger had
    // no driver card, no call button and no way to cancel.
    const syncWithServer = () =>
      Promise.all([refreshActiveRide(), refreshActiveCourierOrder()])
        .then(([activeRideItem, activeCourierItem]) => {
          const flow = usePassengerFlowStore.getState();
          if (activeRideItem === undefined || activeCourierItem === undefined) {
            // The server did not answer: change nothing until it does.
            return;
          }
          if (activeRideItem || activeCourierItem) {
            if (flow.screenState === 'IDLE') {
              if (!activeRideItem && activeCourierItem) {
                setActiveService('Курьер');
              }
              setScreenState('SEARCHING');
            }
            return;
          }

          const hasPendingSearch =
            !!currentRideId || !!activeRideId || !!activeCourierOrderId;
          if (!hasPendingSearch) {
            setShowSearchingDetails(false);
            if (flow.screenState === 'SEARCHING') {
              setScreenState('IDLE');
            }
          }
        })
        .catch(() => {});

    // Runs again when the server answers after an outage (serverDown is a
    // dependency), so a ride that moved on meanwhile shows as it is now.
    if (!serverDown) {
      void syncWithServer();
    }

    const unsubscribe = navigation.addListener('focus', () => {
      void syncWithServer();
      Promise.allSettled([
        refreshProfile(),
        refreshMessagesSummary(),
        refreshThreadUnread(),
      ]);
    });

    return unsubscribe;
  }, [
    activeCourierOrderId,
    activeRideId,
    currentRideId,
    navigation,
    refreshActiveCourierOrder,
    refreshActiveRide,
    refreshProfile,
    refreshMessagesSummary,
    refreshThreadUnread,
    serverDown,
    setActiveService,
    setScreenState,
    setShowSearchingDetails,
  ]);

  useEffect(() => {
    if (!isFocused) {
      return undefined;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isMenuOpen) {
        // Slide it out like a tap on the backdrop does; only clearing the
        // flag hid the dimming and left the panel itself on screen.
        toggleMenuRef.current(false);
        return true;
      }

      if (screenState !== 'IDLE') {
        changeState('IDLE');
        return true;
      }

      return false;
    });

    return () => subscription.remove();
  }, [changeState, isFocused, isMenuOpen, screenState]);

  const fetchNearbyDrivers = useCallback(async () => {
    if (!userLocation) {
      return;
    }

    try {
      const res = await apiClient.get('/drivers/nearby', {
        params: { lat: userLocation.lat, lng: userLocation.lng, radius: 5 },
      });
      setNearbyDrivers(res.data || []);
    } catch (error) {
      console.log('Failed to fetch nearby drivers:', error);
    }
  }, [userLocation]);

  useEffect(() => {
    if (screenState === 'IDLE' && userLocation) {
      void fetchNearbyDrivers();
    }
  }, [fetchNearbyDrivers, screenState, userLocation]);

  useEffect(() => {
    const selectedAddress = route.params?.selectedAddress;
    if (!selectedAddress || !hasValidCoordinates(selectedAddress)) {
      return;
    }

    setToAddress(selectedAddress.address);
    setToCoord({ lat: selectedAddress.lat, lng: selectedAddress.lng });
    setToLocationPrecision('EXACT');
    setSearchMode('route');
    setIsStopSelectionMode(false);
    changeState('ORDER_SETUP');

    const latitude = fromCoord?.lat ?? userLocation?.lat ?? selectedAddress.lat;
    const longitude = fromCoord?.lng ?? userLocation?.lng ?? selectedAddress.lng;
    mapRef.current?.animateToRegion(
      buildRegion(
        [
          { latitude, longitude },
          { latitude: selectedAddress.lat, longitude: selectedAddress.lng },
        ],
        { latitude: selectedAddress.lat, longitude: selectedAddress.lng },
      ),
      350,
    );

    navigation.setParams({ selectedAddress: undefined });
  }, [
    changeState,
    fromCoord?.lat,
    fromCoord?.lng,
    navigation,
    route.params?.selectedAddress,
    setIsStopSelectionMode,
    setSearchMode,
    setToAddress,
    setToCoord,
    setToLocationPrecision,
    userLocation?.lat,
    userLocation?.lng,
  ]);

  const {
    handleGeocodeAndProceed,
    handleCreateRide,
    handleCancelSearchingRide,
    handleRaiseRidePrice,
    handleAddressSelect,
    handleCustomLandmarkSelect,
    openSearchSheet,
  } = usePassengerHomeController({
    activeService,
    fromAddress,
    toAddress,
    fromCoord,
    toCoord,
    fromLocationPrecision,
    toLocationPrecision,
    comment,
    offeredPrice,
    stops,
    searchMode,
    courierItemDescription,
    courierPackageWeight,
    courierPackageSize,
    userLocation,
    currentRideId,
    activeRideId,
    activeCourierOrderId,
    setLoading,
    changeState,
    clearCourierState,
    refreshActiveRide,
    setCurrentRideId,
    setActiveRideId,
    setActiveCourierOrderId,
    setActiveCourierOrder,
    setShowSearchingDetails,
    resetTaxiDraft,
    resetCourierDraft,
    setFromAddress,
    setToAddress,
    setFromCoord,
    setToCoord,
    setFromLocationPrecision,
    setToLocationPrecision,
    setStops,
    setSearchMode,
    setIsStopSelectionMode,
    setSearchInitialField,
  });

  const rideQuote = useRideQuote(
    screenState === 'ORDER_SETUP' && activeService !== 'Курьер',
    fromCoord,
    toCoord,
    stops,
  );

  const toggleMenu = (show: boolean) => {
    if (show) {
      setIsMenuOpen(true);
    }
    Animated.parallel([
      Animated.timing(sideMenuAnim, drawerTiming(show, reduceMotion, show ? 0 : -width)),
      Animated.timing(menuBackdropOpacity, drawerTiming(show, reduceMotion, show ? 1 : 0)),
    ]).start(() => {
      if (!show) {
        setIsMenuOpen(false);
      }
    });
  };
  const toggleMenuRef = useRef(toggleMenu);
  toggleMenuRef.current = toggleMenu;

  const recenterMap = () => {
    if (!userLocation) {
      void locateNow();
      return;
    }

    mapRef.current?.animateToRegion(
      {
        latitude: userLocation.lat,
        longitude: userLocation.lng,
        latitudeDelta: 0.007,
        longitudeDelta: 0.007,
      },
      300,
    );
  };

  const mapPoints = [
    ...(activeRide
      ? activeRideRoute
      : activeCourierOrder
      ? activeCourierRoute
      : displayRoute.length > 0
      ? displayRoute
      : routeCoordinates),
    ...nearbyDrivers.map((driver) => ({ latitude: driver.lat, longitude: driver.lng })),
    ...(userLocation ? [{ latitude: userLocation.lat, longitude: userLocation.lng }] : []),
    ...(driverLocation ? [{ latitude: driverLocation.lat, longitude: driverLocation.lng }] : []),
    ...(courierLocation ? [{ latitude: courierLocation.lat, longitude: courierLocation.lng }] : []),
  ];

  const initialRegion = buildRegion(
    mapPoints,
    toMapPoint(userLocation?.lat, userLocation?.lng) ?? {
      latitude: DEFAULT_LOCATION.lat,
      longitude: DEFAULT_LOCATION.lng,
    },
  );

  if (!profileReady || !userProfile) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.text} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle={currentScheme() === "light" ? "dark-content" : "light-content"} />

        <PassengerMapScene
          mapRef={mapRef}
          initialRegion={initialRegion}
          screenState={screenState}
        userLocation={userLocation}
        nearbyDrivers={nearbyDrivers}
        activeRide={activeRide}
        driverLocation={driverLocation}
        activeCourierOrder={activeCourierOrder}
        courierLocation={courierLocation}
        routeCoordinates={
          activeRide
            ? activeRideRoute
            : activeCourierOrder
            ? activeCourierRoute
            : displayRoute.length > 0
            ? displayRoute
            : routeCoordinates
        }
          onRegionChangeComplete={(region) => {
            if (screenState === 'MAP_PICK') {
              setMapCenter({ lat: region.latitude, lng: region.longitude });
            }
          }}
          showMapPickPin={screenState === 'MAP_PICK'}
          showSearchingRadar={
            screenState === 'SEARCHING' &&
            !activeRide &&
            !activeCourierOrder &&
            !!userLocation &&
            activeService !== 'Еда' &&
            activeService !== 'Межгород' &&
            activeService !== 'Грузовое'
          }
        />

      <ConnectionBanner visible={socketState !== 'connected'} />

      {isFocused && incomingChatToast ? (
        <TouchableOpacity
          style={[styles.chatToast, { top: Math.max(insets.top, 12) + 66 }]}
          activeOpacity={0.9}
          onPress={() => {
            setIncomingChatToast(null);
            if (activeRide?.id) {
              navigation.navigate('ChatScreen', { rideId: activeRide.id });
            }
          }}
        >
          <Text style={styles.chatToastTitle}>{t("Водитель написал")}</Text>
          <Text style={styles.chatToastBody} numberOfLines={2}>
            {incomingChatToast.text}
          </Text>
        </TouchableOpacity>
      ) : null}

      {screenState === 'IDLE' ? (
        <PassengerIdleOverlay
          fromAddress={fromAddress}
          toAddress={toAddress}
          activeService={activeService}
          activeRideId={activeRideId}
          activeRide={activeRide}
          activeCourierOrderId={activeCourierOrderId}
          unreadNotificationsCount={unreadNotificationsCount}
          onOpenMenu={() => toggleMenu(true)}
          onOpenSearch={openSearchSheet}
          onRecenter={recenterMap}
          onOpenActiveRide={() => changeState('SEARCHING')}
          onOpenActiveCourier={() => {
            setActiveService('Курьер');
            changeState('SEARCHING');
          }}
          onSelectService={(service) => {
            setActiveService(service);
            if (service === 'Курьер') {
              resetTaxiDraft();
            } else if (service === 'Еда') {
              setServiceSheet('food');
            } else if (service === 'Межгород') {
              setServiceSheet('intercity');
            } else if (service === 'Грузовое') {
              setServiceSheet('cargo');
            } else if (service === 'Такси') {
              resetCourierDraft();
            }
          }}
        />
      ) : null}

      <PassengerSheetHost
        screenState={screenState}
        activeService={activeService}
        loading={loading}
        rideQuote={rideQuote}
        onRaiseRidePrice={handleRaiseRidePrice}
        fromAddress={fromAddress}
        toAddress={toAddress}
        fromCoord={fromCoord}
        toCoord={toCoord}
        fromLocationPrecision={fromLocationPrecision}
        toLocationPrecision={toLocationPrecision}
        offeredPrice={offeredPrice}
        comment={comment}
        stops={stops}
        isStopSelectionMode={isStopSelectionMode}
        showSearchingDetails={showSearchingDetails}
        mapPickTarget={mapPickTarget}
        searchMode={searchMode}
        searchInitialField={searchInitialField}
        courierItemDescription={courierItemDescription}
        courierPackageWeight={courierPackageWeight}
        courierPackageSize={courierPackageSize}
        userLocation={userLocation}
        activeRide={activeRide}
        activeCourierOrder={activeCourierOrder}
        etaSeconds={etaSeconds}
        rideUnreadCount={activeRide ? (rideUnreadById[activeRide.id] ?? 0) : 0}
        mapCenter={mapCenter}
        onCloseSearch={() => {
          setIsStopSelectionMode(false);
          setSearchMode('route');
          if (toAddress) {
            changeState('ORDER_SETUP');
          } else {
            if (activeService === 'Курьер') {
              resetCourierDraft();
            } else {
              resetTaxiDraft();
            }
            changeState('IDLE');
          }
        }}
        onMapPickStart={(field) => {
          setMapPickTarget(field);
          // Without a location fix the pin sits on the town centre, so "Готово"
          // must work there too even if the map is never moved.
          setMapCenter(
            (field === 'from' ? fromCoord : toCoord) ?? userLocation ?? DEFAULT_LOCATION,
          );
          changeState('MAP_PICK');
        }}
        onSearchSubmit={handleGeocodeAndProceed}
        onAddressSelect={handleAddressSelect}
        onCustomLandmarkSelect={handleCustomLandmarkSelect}
        onDestinationReady={() => {
          setSearchMode('route');
          setIsStopSelectionMode(false);
          changeState('ORDER_SETUP');
        }}
        onMapPickConfirm={async () => {
          if (mapCenter) {
            const addrStr = await resolveAddressForPoint(mapCenter.lat, mapCenter.lng).catch(
              () => t("Точка на карте"),
            );

            if (mapPickTarget === 'stop') {
              setStops((current) => [
                ...current,
                { address: addrStr, lat: mapCenter.lat, lng: mapCenter.lng },
              ]);
              await saveRecentAddress(addrStr, mapCenter.lat, mapCenter.lng);
              setIsStopSelectionMode(false);
              setSearchMode('route');
            } else if (mapPickTarget === 'from') {
              setFromAddress(addrStr);
              setFromCoord({ lat: mapCenter.lat, lng: mapCenter.lng });
              setFromLocationPrecision('EXACT');
              await saveRecentAddress(addrStr, mapCenter.lat, mapCenter.lng);
            } else {
              setToAddress(addrStr);
              setToCoord({ lat: mapCenter.lat, lng: mapCenter.lng });
              setToLocationPrecision('EXACT');
              await saveRecentAddress(addrStr, mapCenter.lat, mapCenter.lng);
            }
          }
          if (mapPickTarget === 'from' && !toAddress) {
            setSearchMode('route');
            changeState('SEARCH');
            return;
          }

          setSearchMode('route');
          changeState('ORDER_SETUP');
        }}
        onOrder={handleCreateRide}
        onEditAddress={() => changeState('SEARCH')}
        onOrderSetupClose={() => {
          if (activeService === 'Курьер') {
            resetCourierDraft();
          } else {
            resetTaxiDraft();
          }
          changeState('IDLE');
        }}
        setPrice={setOfferedPrice}
        setComment={setComment}
        onRequestAddStop={() => {
          setIsStopSelectionMode(true);
          setSearchMode('stop');
          changeState('SEARCH');
        }}
        onRemoveStop={(indexToRemove) =>
          setStops((current) => current.filter((_, index) => index !== indexToRemove))
        }
        setItemDescription={setCourierItemDescription}
        setPackageWeight={setCourierPackageWeight}
        setPackageSize={setCourierPackageSize}
        onCancelSearching={() => {
          void handleCancelSearchingRide();
        }}
        onShowSearchingDetails={() => setShowSearchingDetails(true)}
        onHideSearchingDetails={() => setShowSearchingDetails(false)}
        onOpenRideChat={
          activeRide
            ? () => {
                navigation.navigate('ChatScreen', { rideId: activeRide.id });
              }
            : undefined
        }
      />

      <PassengerSideDrawer
        visible={isMenuOpen}
        sideMenuAnim={sideMenuAnim}
        menuBackdropOpacity={menuBackdropOpacity}
        fullName={userProfile?.fullName}
        phone={userProfile?.phone}
        avatarUrl={userProfile?.avatarUrl}
        unreadNotificationsCount={unreadNotificationsCount}
        unreadMessagesCount={unreadMessagesCount}
        onClose={() => toggleMenu(false)}
        onOpenProfile={() => {
          toggleMenu(false);
          navigation.navigate('PassengerProfile');
        }}
        onOpenNotifications={() => {
          toggleMenu(false);
          navigation.navigate('Notifications');
        }}
        onOpenMessages={() => {
          toggleMenu(false);
          navigation.navigate('Messages');
        }}
        onOpenRideHistory={() => {
          toggleMenu(false);
          navigation.navigate('RideHistory');
        }}
        onOpenCashback={() => {
          toggleMenu(false);
          navigation.navigate('PassengerCashback');
        }}
        onOpenFavoriteAddresses={() => {
          toggleMenu(false);
          navigation.navigate('FavoriteAddresses');
        }}
        onOpenGuide={() => {
          toggleMenu(false);
          navigation.navigate('Guide', { role: 'PASSENGER' });
        }}
        onLogout={async () => {
          toggleMenu(false);
          await logout();
          navigation.replace('Login');
        }}
      />

      {/* Food and intercity open over the map, not as windows of their own.
          They keep this screen's navigation, so a restaurant or a trip list
          still pushes as a full screen and Back returns to the open sheet. */}
      <BottomSheetScreen
        visible={serviceSheet === 'food'}
        title={t("Рестораны")}
        onClose={closeServiceSheet}
      >
        <FoodHomeScreen navigation={navigation as any} route={{ key: 'FoodHome', name: 'FoodHome' } as any} />
      </BottomSheetScreen>
      <BottomSheetScreen
        visible={serviceSheet === 'intercity'}
        title={t("Межгород")}
        onClose={closeServiceSheet}
      >
        <IntercityHomeScreen navigation={navigation as any} route={{ key: 'IntercityHome', name: 'IntercityHome' } as any} />
      </BottomSheetScreen>
      <BottomSheetScreen
        visible={serviceSheet === 'cargo'}
        title={t("Грузовое")}
        onClose={closeServiceSheet}
      >
        <CargoHomeScreen navigation={navigation as any} route={{ key: 'CargoHome', name: 'CargoHome' } as any} />
      </BottomSheetScreen>

      {finishedRide ? (
        <RideCompletionModal
          visible
          rideId={finishedRide.id}
          finalPrice={finishedRide.price}
          promoNote={finishedRide.promoNote}
          driverName={finishedRide.driverName}
          onClose={() => setFinishedRide(null)}
        />
      ) : null}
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
  chatToast: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    zIndex: 120,
  },
  chatToastTitle: { color: colors.text, fontSize: 13, fontWeight: '800', marginBottom: 4 },
  chatToastBody: { color: colors.textMuted, fontSize: 14, fontWeight: '500' },
}));
