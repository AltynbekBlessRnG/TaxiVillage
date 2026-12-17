import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text } from '../../theme/Typography';
import {
  ActivityIndicator,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppMap, MapPin, MapRoute } from '../../components/map/AppMap';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { buildRegion, buildRouteCoordinates } from '../../utils/map';
import { DEFAULT_LOCATION } from '../../utils/defaultRegion';
import { getGoogleDirections } from '../../utils/googleMaps';
import { colors, currentScheme, themed } from '../../theme/colors';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'RideDetails'>;

interface RideStop {
  address: string;
  lat: number;
  lng: number;
}

interface RideData {
  id: string;
  status: string;
  fromAddress: string;
  toAddress: string;
  fromLat?: number;
  fromLng?: number;
  toLat?: number;
  toLng?: number;
  comment?: string;
  stops?: RideStop[];
  estimatedPrice?: number;
  finalPrice?: number;
  driver?: {
    fullName?: string;
    documentsVerified?: boolean;
    car?: {
      make?: string;
      model?: string;
      color?: string;
      plateNumber?: string;
    };
  };
}

export const RideDetailsScreen: React.FC<Props> = ({ route, navigation }) => {
  const insets = useSafeAreaInsets();
  const { rideId } = route.params;
  const [ride, setRide] = useState<RideData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRide = useCallback(() => {
    setLoading(true);
    return apiClient
      .get(`/rides/${rideId}`)
      .then((response) => setRide(response.data))
      .finally(() => setLoading(false));
  }, [rideId]);

  useEffect(() => {
    loadRide().catch(() => null);
  }, [loadRide]);

  useFocusEffect(
    useCallback(() => {
      loadRide().catch(() => null);
      return undefined;
    }, [loadRide]),
  );

  const routeCoordinates = useMemo(
    () =>
      buildRouteCoordinates({
        fromLat: ride?.fromLat,
        fromLng: ride?.fromLng,
        stops: ride?.stops ?? [],
        toLat: ride?.toLat,
        toLng: ride?.toLng,
      }),
    [ride?.fromLat, ride?.fromLng, ride?.stops, ride?.toLat, ride?.toLng],
  );

  // The straight from-stops-to line until the road route arrives, and if it
  // never does.
  const [roadRoute, setRoadRoute] = useState<typeof routeCoordinates | null>(null);
  useEffect(() => {
    setRoadRoute(null);
    if (routeCoordinates.length < 2) {
      return undefined;
    }
    let cancelled = false;
    const [first, ...rest] = routeCoordinates;
    const last = rest.pop()!;
    getGoogleDirections({
      origin: { lat: first.latitude, lng: first.longitude },
      destination: { lat: last.latitude, lng: last.longitude },
      waypoints: rest.map((point) => ({ lat: point.latitude, lng: point.longitude })),
    })
      .then((directions) => {
        if (!cancelled && directions.coordinates.length >= 2) {
          setRoadRoute(directions.coordinates);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [routeCoordinates]);

  const initialRegion = useMemo(
    () =>
      buildRegion(routeCoordinates, {
        latitude: ride?.fromLat ?? DEFAULT_LOCATION.lat,
        longitude: ride?.fromLng ?? DEFAULT_LOCATION.lng,
      }),
    [ride?.fromLat, ride?.fromLng, routeCoordinates],
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.text} />
      </View>
    );
  }

  return (
    <FadeInScreen>
    <View style={styles.container}>
      <StatusBar barStyle={currentScheme() === "light" ? "dark-content" : "light-content"} translucent backgroundColor="transparent" />

      <AppMap initialRegion={initialRegion}>
        <MapRoute id="ride-status-route" coordinates={roadRoute ?? routeCoordinates} color={colors.info} width={4} />

        {ride?.fromLat && ride?.fromLng ? (
          <MapPin coordinate={{ latitude: ride.fromLat, longitude: ride.fromLng }} color={colors.infoStrong} />
        ) : null}

        {ride?.stops?.map((stop, index) => (
          <MapPin
            key={`${ride.id}-stop-${index}`}
            coordinate={{ latitude: stop.lat, longitude: stop.lng }}
            color={colors.foodStrong}
          />
        ))}

        {ride?.toLat && ride?.toLng ? (
          <MapPin coordinate={{ latitude: ride.toLat, longitude: ride.toLng }} color={colors.dangerStrong} shape="square" />
        ) : null}
      </AppMap>

      <TouchableOpacity
        style={[styles.backBtn, { top: Math.max(insets.top, 12) + 8 }]}
        onPress={() => navigation.goBack()}
      >
        <Text style={styles.backBtnText}>{t("← Назад")}</Text>
      </TouchableOpacity>

      <View style={styles.bottomSheet}>
        <View style={styles.handleBar} />

        <Text style={styles.eyebrow}>{t("Детали поездки")}</Text>
        <Text style={styles.title}>{translateStatus(ride?.status || '')}</Text>

        {ride?.driver ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>{t("Водитель")}</Text>
            <Text style={styles.cardValue}>{ride.driver.fullName || t("Водитель")}</Text>
            <Text style={styles.cardMeta}>
              {[ride.driver.car?.make, ride.driver.car?.model, ride.driver.car?.color, ride.driver.car?.plateNumber]
                .filter(Boolean)
                .join(' • ') || t("Автомобиль не указан")}
            </Text>
            <VerifiedBadge verified={ride.driver.documentsVerified} />
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.routePoint}>
            <View style={[styles.dot, { backgroundColor: colors.info }]} />
            <Text style={styles.addressText} numberOfLines={1}>{ride?.fromAddress}</Text>
          </View>

          {ride?.stops?.map((stop, index) => (
            <View key={`${stop.address}-${index}`} style={styles.routePoint}>
              <View style={[styles.dot, { backgroundColor: colors.foodStrong }]} />
              <Text style={styles.addressText} numberOfLines={1}>{t("Заезд: {0}", [stop.address])}</Text>
            </View>
          ))}

          <View style={styles.routePoint}>
            <View style={[styles.dot, { backgroundColor: colors.danger }]} />
            <Text style={styles.addressText} numberOfLines={1}>{ride?.toAddress}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>{t("Стоимость поездки")}</Text>
            <Text style={styles.priceValue}>{Math.round(Number(ride?.finalPrice || ride?.estimatedPrice || 0))} ₸</Text>
          </View>

          {ride?.comment ? (
            <>
              <View style={styles.divider} />
              <Text style={styles.commentLabel}>{t("Комментарий")}</Text>
              <Text style={styles.commentText}>{ride.comment}</Text>
            </>
          ) : null}
        </View>
      </View>
    </View>
    </FadeInScreen>
  );
};

function translateStatus(status: string): string {
  const labels: Record<string, string> = {
    SEARCHING_DRIVER: t("Поиск водителя"),
    DRIVER_ASSIGNED: t("Водитель назначен"),
    ON_THE_WAY: t("Водитель едет"),
    DRIVER_ARRIVED: t("Водитель прибыл"),
    IN_PROGRESS: t("Поездка в пути"),
    COMPLETED: t("Поездка завершена"),
    CANCELED: t("Поездка отменена"),
  };
  return t(labels[status] || 'Поездка');
}

const styles = themed(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  backBtn: {
    position: 'absolute',
    left: 20,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    zIndex: 10,
  },
  backBtnText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  bottomSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 24,
    paddingBottom: 40,
    borderWidth: 1,
    borderColor: colors.border,
  },
  handleBar: {
    width: 40,
    height: 4,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 18,
  },
  eyebrow: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900',
    marginBottom: 14,
    textAlign: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 6,
  },
  cardValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 4,
  },
  cardMeta: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  routePoint: { flexDirection: 'row', alignItems: 'center', marginVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 12 },
  addressText: { color: colors.textMuted, fontSize: 15, fontWeight: '500', flex: 1 },
  divider: { height: 1, backgroundColor: colors.surfaceRaised, marginVertical: 12 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  priceLabel: { color: colors.textSecondary, fontSize: 14, fontWeight: '500' },
  priceValue: { color: colors.info, fontSize: 22, fontWeight: '800' },
  commentLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 6,
  },
  commentText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
}));
