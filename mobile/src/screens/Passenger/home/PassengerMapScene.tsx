import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';
import { AppMap, MapPin, MapRoute, MapViewMarker, type AppMapRef, type Region } from '../../../components/map/AppMap';
import { colors, themed } from '../../../theme/colors';
import { useReduceMotion } from '../../../hooks/useReduceMotion';
import { distanceMeters } from '../../../utils/map';
import { CarBadge } from '../../../components/Car/CarBadge';

type Props = {
  mapRef: React.RefObject<AppMapRef | null>;
  initialRegion: Region;
  screenState: 'IDLE' | 'SEARCH' | 'MAP_PICK' | 'ORDER_SETUP' | 'SEARCHING';
  userLocation?: { lat: number; lng: number } | null;
  nearbyDrivers: Array<{ id: string; lat: number; lng: number; fullName: string }>;
  activeRide?: any;
  driverLocation?: { lat: number; lng: number } | null;
  activeCourierOrder?: any;
  courierLocation?: { lat: number; lng: number } | null;
  routeCoordinates: Array<{ latitude: number; longitude: number }>;
  onRegionChangeComplete?: (region: Region) => void;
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
  small?: boolean;
}> = ({ lat, lng, colorName, small = false }) => (
  <MapViewMarker coordinate={{ latitude: lat, longitude: lng }}>
    <CarBadge colorName={small ? null : colorName} size={small ? 30 : 40} />
  </MapViewMarker>
);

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
    <MapViewMarker coordinate={{ latitude: lat, longitude: lng }}>
      <View style={styles.radarContainer} pointerEvents="none">
        <Animated.View style={[styles.radarRing, buildRingStyle(pulseA)]} />
        <Animated.View style={[styles.radarRing, buildRingStyle(pulseB)]} />
        <View style={styles.radarCore} />
      </View>
    </MapViewMarker>
  );
};

export const PassengerMapScene: React.FC<Props> = React.memo(({
  mapRef,
  initialRegion,
  screenState,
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
}) => {
  const { height } = useWindowDimensions();
  // Routing snaps the pickup onto a road, often a few metres from the GPS fix.
  const pickup = !activeRide && !activeCourierOrder && routeCoordinates.length >= 2
    ? routeCoordinates[0]
    : null;
  const atPickup = userLocation && pickup && distanceMeters(userLocation, {
    lat: pickup.latitude,
    lng: pickup.longitude,
  }) < 35;
  return (
    <View style={styles.mapContainer}>
      <AppMap
        ref={mapRef}
        initialRegion={initialRegion}
        onRegionChangeComplete={onRegionChangeComplete}
        // The order sheet covers a bit over half the screen; frame the route in
        // the strip above it, below the menu button.
        fitCoordinates={screenState === 'ORDER_SETUP' ? routeCoordinates : undefined}
        fitPadding={{ top: 110, right: 48, bottom: Math.round(height * 0.58), left: 48 }}
      >
        <MapRoute
          id="passenger-route"
          coordinates={routeCoordinates}
          color={colors.accent}
          width={5}
        />

        {/* Ends of the route being ordered; a live ride draws its own below. */}
        {pickup ? (
          <>
            <MapPin coordinate={pickup} color={colors.accent} />
            <MapPin
              coordinate={routeCoordinates[routeCoordinates.length - 1]}
              color={colors.text}
              shape="square"
            />
          </>
        ) : null}

        {userLocation && !showSearchingRadar && !atPickup ? (
          <MapPin coordinate={{ latitude: userLocation.lat, longitude: userLocation.lng }} color={colors.accent} size={16} />
        ) : null}

        {showSearchingRadar && userLocation ? (
          <SearchingRadarMarker lat={userLocation.lat} lng={userLocation.lng} />
        ) : null}

        {!activeRide && !activeCourierOrder
          ? nearbyDrivers.map((driver) => (
              <CarMarker key={driver.id} lat={driver.lat} lng={driver.lng} small />
            ))
          : null}

        {activeRide?.fromLat && activeRide?.fromLng ? (
          <MapPin coordinate={{ latitude: activeRide.fromLat, longitude: activeRide.fromLng }} color={colors.accent} />
        ) : null}
        {activeRide?.stops?.map((stop: any, index: number) => (
          <MapPin key={`${activeRide.id}-stop-${index}`} coordinate={{ latitude: stop.lat, longitude: stop.lng }} color={colors.foodStrong} />
        ))}
        {activeRide?.toLat && activeRide?.toLng ? (
          <MapPin coordinate={{ latitude: activeRide.toLat, longitude: activeRide.toLng }} color={colors.text} shape="square" />
        ) : null}
        {driverLocation ? (
          <CarMarker lat={driverLocation.lat} lng={driverLocation.lng} colorName={activeRide?.driver?.car?.color} />
        ) : null}

        {activeCourierOrder?.pickupLat && activeCourierOrder?.pickupLng ? (
          <MapPin coordinate={{ latitude: activeCourierOrder.pickupLat, longitude: activeCourierOrder.pickupLng }} color={colors.accent} />
        ) : null}
        {activeCourierOrder?.dropoffLat && activeCourierOrder?.dropoffLng ? (
          <MapPin coordinate={{ latitude: activeCourierOrder.dropoffLat, longitude: activeCourierOrder.dropoffLng }} color={colors.text} shape="square" />
        ) : null}
        {courierLocation ? (
          <MapPin coordinate={{ latitude: courierLocation.lat, longitude: courierLocation.lng }} color={colors.warning} />
        ) : null}
      </AppMap>

      {showMapPickPin ? (
        <View style={styles.centerPinContainer} pointerEvents="none">
          <View style={styles.ashenPin} />
        </View>
      ) : null}
    </View>
  );
});

const styles = themed(() => StyleSheet.create({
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
    backgroundColor: colors.accent + '2E',
    borderWidth: 1,
    borderColor: colors.accent + '59',
  },
  radarCore: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.accent,
    borderWidth: 3,
    borderColor: colors.surface,
  },
}));
