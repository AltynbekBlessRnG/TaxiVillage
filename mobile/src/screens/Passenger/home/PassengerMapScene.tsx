import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { darkMinimalMapStyle } from '../../../utils/mapStyle';
import { colors } from '../../../theme/colors';
import { useReduceMotion } from '../../../hooks/useReduceMotion';
import { CarBadge } from '../../../components/Car/CarBadge';

type Props = {
  mapRef: React.RefObject<MapView | null>;
  initialRegion: any;
  screenState: 'IDLE' | 'SEARCH' | 'MAP_PICK' | 'ORDER_SETUP' | 'SEARCHING';
  activeService: 'Такси' | 'Курьер' | 'Еда' | 'Межгород';
  userLocation?: { lat: number; lng: number } | null;
  nearbyDrivers: Array<{ id: string; lat: number; lng: number; fullName: string }>;
  activeRide?: any;
  driverLocation?: { lat: number; lng: number } | null;
  activeCourierOrder?: any;
  courierLocation?: { lat: number; lng: number } | null;
  routeCoordinates: Array<{ latitude: number; longitude: number }>;
  onRegionChangeComplete?: (region: any) => void;
  showMapPickPin?: boolean;
  showSearchingRadar?: boolean;
};

// A car where the driver is, in the colour of their car when it is the one
// coming for you; free drivers nearby are small grey cars. Pins read as
// places, and a red pin next to the route looked like a second destination.
const CarMarker: React.FC<{
  lat: number;
  lng: number;
  colorName?: string | null;
  title?: string;
  small?: boolean;
}> = ({ lat, lng, colorName, title, small = false }) => {
  // Android snapshots custom markers; stop re-rendering once the icon font
  // has drawn, or every map frame repaints the bitmap.
  const [tracks, setTracks] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTracks(false), 600);
    return () => clearTimeout(timer);
  }, [colorName]);
  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      title={title}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
    >
      <CarBadge colorName={small ? null : colorName} size={small ? 30 : 40} />
    </Marker>
  );
};

const SearchingRadarMarker: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const pulseA = useRef(new Animated.Value(0)).current;
  const pulseB = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (reduceMotion) {
      // Two still rings mark the search area without pulsing.
      pulseA.setValue(0.35);
      pulseB.setValue(0.7);
      return undefined;
    }

    const makePulse = (value: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(value, {
            toValue: 1,
            duration: 1800,
            useNativeDriver: true,
          }),
          Animated.timing(value, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      );

    const animationA = makePulse(pulseA, 0);
    const animationB = makePulse(pulseB, 900);
    animationA.start();
    animationB.start();

    return () => {
      animationA.stop();
      animationB.stop();
    };
  }, [pulseA, pulseB, reduceMotion]);

  const buildRingStyle = (value: Animated.Value) => ({
    transform: [
      {
        scale: value.interpolate({
          inputRange: [0, 1],
          outputRange: [0.35, 1.8],
        }),
      },
    ],
    opacity: value.interpolate({
      inputRange: [0, 0.7, 1],
      outputRange: [0.6, 0.25, 0],
    }),
  });

  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges
      zIndex={2}
    >
      <View style={styles.radarContainer}>
        <Animated.View style={[styles.radarRing, buildRingStyle(pulseA)]} />
        <Animated.View style={[styles.radarRing, buildRingStyle(pulseB)]} />
        <View style={styles.radarCore} />
      </View>
    </Marker>
  );
};

export const PassengerMapScene: React.FC<Props> = React.memo(({
  mapRef,
  initialRegion,
  screenState,
  activeService,
  userLocation,
  nearbyDrivers,
  activeRide,
  driverLocation,
  activeCourierOrder,
  courierLocation,
  routeCoordinates,
  onRegionChangeComplete,
  showMapPickPin,
  showSearchingRadar,
}) => (
  <View style={styles.mapContainer}>
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFillObject}
      initialRegion={initialRegion}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
      // customMapStyle lives only in the Google map view, so on iOS the dark
      // palette never lands and Apple Maps renders light inside a black app.
      userInterfaceStyle="dark"
      mapType="standard"
      customMapStyle={darkMinimalMapStyle}
      showsUserLocation={false}
      // Apple puts its attribution and Legal link in the bottom-left corner,
      // which is exactly where the service tabs sit; Apple requires that label
      // to stay visible, so lift it clear of them.
      legalLabelInsets={Platform.OS === 'ios' ? { top: 0, left: 0, right: 0, bottom: 110 } : undefined}
      onRegionChangeComplete={onRegionChangeComplete}
    >
      {userLocation ? (
        <Marker identifier="user" coordinate={{ latitude: userLocation.lat, longitude: userLocation.lng }} title="Вы" pinColor={colors.infoStrong} />
      ) : null}

      {showSearchingRadar && userLocation ? (
        <SearchingRadarMarker lat={userLocation.lat} lng={userLocation.lng} />
      ) : null}

      {!activeRide && !activeCourierOrder
        ? nearbyDrivers.map((driver) => (
            <CarMarker key={driver.id} lat={driver.lat} lng={driver.lng} title={driver.fullName} small />
          ))
        : null}

      {routeCoordinates.length >= 2 ? (
        <Polyline
          coordinates={routeCoordinates}
          strokeColor={activeService === 'Курьер' || activeCourierOrder ? colors.warning : colors.info}
          strokeWidth={4}
          lineDashPattern={
            activeRide?.status === 'SEARCHING_DRIVER' ||
            activeCourierOrder?.status === 'SEARCHING_COURIER' ||
            screenState === 'SEARCHING'
              ? [8, 6]
              : undefined
          }
        />
      ) : null}

      {activeRide?.fromLat && activeRide?.fromLng ? (
        <Marker coordinate={{ latitude: activeRide.fromLat, longitude: activeRide.fromLng }} title="Подача" pinColor={colors.infoStrong} />
      ) : null}
      {activeRide?.stops?.map((stop: any, index: number) => (
        <Marker key={`${activeRide.id}-stop-${index}`} coordinate={{ latitude: stop.lat, longitude: stop.lng }} title={stop.address} pinColor={colors.foodStrong} />
      ))}
      {activeRide?.toLat && activeRide?.toLng ? (
        <Marker coordinate={{ latitude: activeRide.toLat, longitude: activeRide.toLng }} title="Назначение" pinColor={colors.dangerStrong} />
      ) : null}
      {driverLocation ? (
        <CarMarker
          lat={driverLocation.lat}
          lng={driverLocation.lng}
          colorName={activeRide?.driver?.car?.color}
          title="Водитель"
        />
      ) : null}

      {activeCourierOrder?.pickupLat && activeCourierOrder?.pickupLng ? (
        <Marker coordinate={{ latitude: activeCourierOrder.pickupLat, longitude: activeCourierOrder.pickupLng }} title="Забор" pinColor={colors.infoStrong} />
      ) : null}
      {activeCourierOrder?.dropoffLat && activeCourierOrder?.dropoffLng ? (
        <Marker coordinate={{ latitude: activeCourierOrder.dropoffLat, longitude: activeCourierOrder.dropoffLng }} title="Доставка" pinColor={colors.dangerStrong} />
      ) : null}
      {courierLocation ? (
        <Marker coordinate={{ latitude: courierLocation.lat, longitude: courierLocation.lng }} title="Курьер" pinColor={colors.warning} />
      ) : null}
    </MapView>

    {showMapPickPin ? (
      <View style={styles.centerPinContainer} pointerEvents="none">
        <View style={styles.ashenPin} />
      </View>
    ) : null}
  </View>
));

const styles = StyleSheet.create({
  mapContainer: { ...StyleSheet.absoluteFillObject, zIndex: 1 },
  centerPinContainer: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -40,
    marginLeft: -11,
    zIndex: 5,
  },
  ashenPin: {
    width: 22,
    height: 22,
    backgroundColor: colors.white,
    borderRadius: 11,
    borderBottomLeftRadius: 0,
    transform: [{ rotate: '45deg' }],
    borderWidth: 4,
    borderColor: colors.shadow,
  },
  radarContainer: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarRing: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(59,130,246,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.35)',
  },
  radarCore: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.info,
    borderWidth: 3,
    borderColor: colors.infoTextSoft,
  },
});
