import React, { useCallback, useEffect, useState } from 'react';
import { Text } from '../../theme/Typography';
import { Linking, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createIntercitySocket } from '../../api/intercitySocket';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import {
  Avatar,
  PickupLine,
  RoundIcon,
  RouteLine,
  StepProgress,
  type ProgressStep,
} from '../../components/Sheet/SheetParts';
import { plural } from '../../utils/plural';
import { formatTripCar, splitIntercityDeparture } from '../../constants/intercity';
import { loadAuth } from '../../storage/authStorage';
import { useThreadUnread } from '../../hooks/useThreadUnread';
import { colors, themed, themedList } from '../../theme/colors';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityTripStatus'>;

/** Until the car leaves, the passenger can still give the seat back. */
const CANCELABLE_STATUSES = ['CONFIRMED', 'BOARDING'];

const cancelReasons: Record<string, string> = themed(() => ({
  PASSENGER: t("Вы отменили бронь. Место снова свободно для других."),
  DRIVER: t("Водитель снял вашу бронь. Поищите другой рейс на это направление."),
  TRIP_CANCELED: t("Водитель отменил рейс. Поищите другой рейс на это направление."),
}));

const STAGE_KEYS = ['CONFIRMED', 'BOARDING', 'IN_PROGRESS', 'COMPLETED'];
const TRIP_STEPS: ProgressStep[] = themedList(() => ([
  { icon: 'checkmark', label: t("Бронь") },
  { icon: 'people-outline', label: t("Посадка") },
  { icon: 'car-outline', label: t("В пути") },
  { icon: 'flag-outline', label: t("Приехали") },
]));

export const IntercityTripStatusScreen: React.FC<Props> = ({ navigation, route }) => {
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { intercityUnreadByThread, refresh: refreshThreadUnread } = useThreadUnread({ autoRefresh: false });

  const loadOrder = useCallback(() => {
    apiClient
      .get(`/intercity-bookings/${route.params.bookingId}`)
      .then((response) => setOrder(response.data))
      .finally(() => setLoading(false));
  }, [route.params.bookingId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  useFocusEffect(
    useCallback(() => {
      refreshThreadUnread().catch(() => null);
      loadOrder();
      return undefined;
    }, [loadOrder, refreshThreadUnread]),
  );

  useEffect(() => {
    let isMounted = true;
    let socket: Socket | null = null;

    const setupSocket = async () => {
      const auth = await loadAuth();
      if (!auth?.accessToken || !isMounted) {
        return;
      }

      socket = createIntercitySocket(auth.accessToken);
      socket.on('connect', () => {
        socket?.emit('join:intercity-booking', { bookingId: route.params.bookingId });
      });
      socket.on('intercity-booking:updated', (nextOrder: any) => {
        if (!isMounted || nextOrder?.id !== route.params.bookingId) {
          return;
        }
        setOrder(nextOrder);
        setLoading(false);
      });
    };

    setupSocket().catch(() => null);

    return () => {
      isMounted = false;
      socket?.disconnect();
    };
  }, [route.params.bookingId]);

  const cancelBooking = async () => {
    setConfirmVisible(false);
    setCanceling(true);
    try {
      const response = await apiClient.post(`/intercity-bookings/${route.params.bookingId}/cancel`);
      setOrder(response.data);
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось отменить бронь");
      setErrorMessage(Array.isArray(message) ? message.join(', ') : message);
    } finally {
      setCanceling(false);
    }
  };

  // Same tree as the loaded screen, so the sheet stays put when data lands.
  if (loading) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.accent} title={t("Моя поездка")} />
      </FadeInScreen>
    );
  }

  const trip = order?.trip;
  const driverName = trip?.driver?.fullName || trip?.driver?.user?.phone || t("Водитель");
  const driverPhone = trip?.driver?.user?.phone;
  const when = splitIntercityDeparture(trip?.departureAt);
  const stageIndex = Math.max(STAGE_KEYS.indexOf(order?.status), 0);
  const chatUnread = trip ? intercityUnreadByThread[`TRIP:${trip.id}`] ?? 0 : 0;
  const seats = Number(order?.seatsBooked || 1);
  const canCancel = CANCELABLE_STATUSES.includes(order?.status);

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      accentColor={colors.accent}
      title={t("Моя поездка")}
      onBack={() => navigation.navigate('PassengerHome', {})}
      footer={
        canCancel ? (
          <TouchableOpacity
            style={styles.ghostButton}
            activeOpacity={0.9}
            disabled={canceling}
            onPress={() => setConfirmVisible(true)}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{canceling ? t("Отменяем…") : t("Отменить бронь")}</Text>
          </TouchableOpacity>
        ) : undefined
      }
    >
      <View style={styles.card}>
        <RouteLine
          from={trip?.fromCity || '—'}
          to={trip?.toCity || '—'}
          fromNote={trip?.departWhenFull ? t("как заполнится, с {0}", [when.time]) : `${when.time}, ${when.day}`}
        />
        {order?.pickupAddress ? <PickupLine address={order.pickupAddress} /> : null}
        {order?.status === 'CANCELED' ? (
          <Text style={styles.canceledText}>{cancelReasons[order?.canceledBy] || t("Бронь отменена.")}</Text>
        ) : (
          <View style={styles.progressWrap}>
            <StepProgress steps={TRIP_STEPS} current={stageIndex} />
          </View>
        )}
      </View>

      {trip?.driver ? (
        <View style={[styles.card, styles.personRow]}>
          <Avatar name={trip.driver.fullName} size={48} />
          <View style={styles.flex}>
            <Text style={styles.personName} numberOfLines={1}>{driverName}</Text>
            <Text style={styles.personSub} numberOfLines={1}>{formatTripCar(trip) || t("Авто не указано")}</Text>
            <VerifiedBadge verified={trip.driver.documentsVerified} />
          </View>
          {/* A cancelled booking has nothing left to discuss with the driver. */}
          {order?.status !== 'CANCELED' ? (
            <>
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('IntercityChat', {
                    threadType: 'TRIP',
                    threadId: trip.id,
                    title: t("Рейс {0} → {1}", [trip.fromCity, trip.toCity]),
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={chatUnread > 0 ? t("Чат рейса, новых: {0}", [chatUnread]) : t("Чат рейса")}
              >
                <RoundIcon name="chatbubble-outline" />
                {chatUnread > 0 ? (
                  <View style={styles.unread}>
                    <Text style={styles.unreadText}>{Math.min(chatUnread, 99)}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
              {driverPhone ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`tel:${driverPhone}`).catch(() => null)}
                  accessibilityRole="button"
                  accessibilityLabel={t("Позвонить водителю {0}", [driverPhone])}
                >
                  <RoundIcon name="call-outline" accent />
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.card, styles.sumRow]}>
        <View style={styles.seatsInfo}>
          <MaterialCommunityIcons name="car-seat" size={18} color={colors.sheetTextSecondary} />
          <Text style={styles.seatsText}>
            {seats} {plural(seats, [t("место"), t("места"), t("мест")])}
          </Text>
        </View>
        <Text style={styles.sumText}>{Math.round(Number(order?.totalPrice || 0))} ₸</Text>
      </View>

      <DarkAlertModal
        visible={confirmVisible}
        title={t("Отменить бронь?")}
        message={t("Водитель получит уведомление, а ваше место станет свободным для других пассажиров.")}
        primaryLabel={t("Отменить бронь")}
        secondaryLabel={t("Не отменять")}
        primaryVariant="danger"
        onPrimary={() => {
          cancelBooking().catch(() => null);
        }}
        onSecondary={() => setConfirmVisible(false)}
      />
      <DarkAlertModal
        visible={Boolean(errorMessage)}
        title={t("Межгород")}
        message={errorMessage || ''}
        onPrimary={() => setErrorMessage(null)}
      />
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  progressWrap: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  canceledText: {
    color: colors.dangerText,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    marginTop: 14,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  personName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  personSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  unread: {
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
  unreadText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  sumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderRadius: 20,
  },
  seatsInfo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  seatsText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  sumText: { color: colors.text, fontSize: 20, fontWeight: '900' },
  ghostButton: {
    minHeight: 56,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostButtonText: { color: colors.text, fontSize: 16, fontWeight: '800' },
}));
