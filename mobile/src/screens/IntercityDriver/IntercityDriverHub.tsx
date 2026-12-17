import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text } from '../../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createIntercitySocket } from '../../api/intercitySocket';
import { loadAuth } from '../../storage/authStorage';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { OptionPickerModal } from '../../components/OptionPickerModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { FadeInScreen } from '../../components/FadeInScreen';
import { Avatar, PickupLine, RouteLine, SeatIcons } from '../../components/Sheet/SheetParts';
import { formatIntercityDateTime, splitIntercityDeparture } from '../../constants/intercity';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

export type HubTab = 'requests' | 'trips';

const TRIP_STATUS: Record<string, { label: string; color: string }> = themed(() => ({
  PLANNED: { label: t("Запланирован"), color: colors.accent },
  BOARDING: { label: t("Посадка"), color: colors.warning },
  IN_PROGRESS: { label: t("В пути"), color: colors.success },
  COMPLETED: { label: t("Завершён"), color: colors.sheetTextSecondary },
  CANCELED: { label: t("Отменён"), color: colors.sheetTextSecondary },
}));

const ACTIVE_ORDER = ['CONFIRMED', 'DRIVER_EN_ROUTE', 'BOARDING', 'IN_PROGRESS'];

const errorText = (error: any, fallback: string) => {
  const message = error?.response?.data?.message || fallback;
  return Array.isArray(message) ? message.join(', ') : message;
};

const whenLabel = (iso?: string, whenFull?: boolean) => {
  const { time, day } = splitIntercityDeparture(iso);
  return whenFull ? t("{0}, как заполнится", [day]) : `${day}, ${time}`;
};

/** Seats taken in a trip: active bookings plus the ones filled outside the app. */
const takenSeats = (trip: any) =>
  (Array.isArray(trip.bookings) ? trip.bookings : [])
    .filter((booking: any) => booking.status !== 'CANCELED')
    .reduce((sum: number, booking: any) => sum + Number(booking.seatsBooked || 0), 0) +
  Number(trip.offlineSeats || 0);

/** The driver's intercity: passengers' requests and the driver's own trips, as two tabs. */
export const IntercityDriverHub: React.FC<{ initialTab: HubTab }> = ({ initialTab }) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [tab, setTab] = useState<HubTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [trips, setTrips] = useState<any[]>([]);
  const [currentTripId, setCurrentTripId] = useState<string | null>(null);
  const [inviteFor, setInviteFor] = useState<any | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modal, setModal] = useState<{ title: string; message: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [available, myOrders, myTrips, current] = await Promise.all([
        apiClient.get('/intercity-orders/available'),
        apiClient.get('/intercity-orders/driver/my').catch(() => ({ data: [] })),
        apiClient.get('/intercity-trips/my').catch(() => ({ data: [] })),
        apiClient.get('/intercity-trips/current').catch(() => ({ data: null })),
      ]);
      setRequests(Array.isArray(available.data) ? available.data : []);
      const orders = Array.isArray(myOrders.data) ? myOrders.data : [];
      setActiveOrder(orders.find((order: any) => ACTIVE_ORDER.includes(order.status)) ?? null);
      setTrips(Array.isArray(myTrips.data) ? myTrips.data : []);
      setCurrentTripId(current.data?.id ?? null);
    } catch (error: any) {
      setModal({ title: t("Межгород"), message: errorText(error, t("Не удалось загрузить заявки пассажиров")) });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData().catch(() => null);
      return undefined;
    }, [loadData]),
  );

  useEffect(() => {
    let mounted = true;
    let socket: Socket | null = null;
    loadAuth()
      .then((auth) => {
        if (!auth?.accessToken || !mounted) {
          return;
        }
        socket = createIntercitySocket(auth.accessToken);
        const reload = () => {
          if (mounted) {
            loadData().catch(() => null);
          }
        };
        socket.on('intercity-order:updated', reload);
        socket.on('intercity-trip:updated', reload);
        socket.on('intercity-booking:updated', reload);
      })
      .catch(() => null);
    return () => {
      mounted = false;
      socket?.disconnect();
    };
  }, [loadData]);

  const plannedTrips = useMemo(() => trips.filter((trip) => trip.status === 'PLANNED'), [trips]);
  const orderedTrips = useMemo(() => {
    const current = trips.find((trip) => trip.id === currentTripId);
    const rest = trips.filter((trip) => trip.id !== currentTripId);
    return current ? [current, ...rest] : rest;
  }, [currentTripId, trips]);

  const acceptOrder = async (orderId: string) => {
    setBusyId(orderId);
    try {
      await apiClient.post(`/intercity-orders/${orderId}/accept`);
      await loadData();
      navigation.navigate('IntercityDriverOrder', { orderId });
    } catch (error: any) {
      setModal({ title: t("Не получилось"), message: errorText(error, t("Не удалось взять заявку")) });
    } finally {
      setBusyId(null);
    }
  };

  const inviteToTrip = async (tripId: string, orderId: string) => {
    setInviteFor(null);
    setBusyId(orderId);
    try {
      await apiClient.post(`/intercity-trips/${tripId}/invite-order`, { orderId });
      setModal({
        title: t("Приглашение отправлено"),
        message: t("Пассажир увидит приглашение в ваш рейс и сможет согласиться или отказаться."),
      });
      await loadData();
    } catch (error: any) {
      setModal({ title: t("Не получилось"), message: errorText(error, t("Не удалось отправить приглашение")) });
    } finally {
      setBusyId(null);
    }
  };

  const inviteLater = (order: any) => {
    if (plannedTrips.length === 0) {
      setModal({
        title: t("Сначала создайте рейс"),
        message: t("Пассажира можно позвать только в свой рейс. Создайте его кнопкой внизу."),
      });
      return;
    }
    setInviteFor(order);
  };

  return (
    <FadeInScreen>
      <ServiceScreen
        asSheet
        loading={loading}
        accentColor={colors.accent}
        title={t("Межгород")}
        footer={
          <TouchableOpacity
            style={styles.whiteButton}
            onPress={() => navigation.navigate('IntercityTrip', {})}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={22} color={colors.textInverse} />
            <Text style={styles.whiteButtonText}>{t("Создать рейс")}</Text>
          </TouchableOpacity>
        }
      >
        <View style={styles.tabs} accessibilityRole="tablist">
          {(
            [
              ['requests', 'Заявки'],
              ['trips', 'Мои рейсы'],
            ] as const
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.tab, tab === key && styles.tabOn]}
              onPress={() => setTab(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
            >
              <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'requests' ? (
          <>
            {activeOrder ? (
              <TouchableOpacity
                style={[styles.card, styles.activeCard]}
                onPress={() => navigation.navigate('IntercityDriverOrder', { orderId: activeOrder.id })}
                accessibilityRole="button"
              >
                <View style={styles.cardTop}>
                  <Text style={[styles.status, { color: colors.accent }]}>{t("● Ваша заявка")}</Text>
                  <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
                </View>
                <RouteLine from={activeOrder.fromCity} to={activeOrder.toCity} />
                <PickupLine address={activeOrder.pickupAddress} />
              </TouchableOpacity>
            ) : null}
            {requests.length === 0 ? (
              <View style={[styles.card, styles.empty]}>
                <MaterialCommunityIcons name="account-search-outline" size={32} color={colors.sheetTextSecondary} />
                <Text style={styles.emptyText}>{t("Новых заявок пока нет")}</Text>
              </View>
            ) : (
              requests.map((order) => {
                const name = order.passenger?.fullName || order.passenger?.user?.phone || t("Пассажир");
                const busy = busyId === order.id;
                return (
                  <View key={order.id} style={styles.card}>
                    <View style={styles.cardTop}>
                      <Text style={styles.when}>{whenLabel(order.departureAt)}</Text>
                      <Text style={styles.price}>{Math.round(Number(order.price || 0))} ₸</Text>
                    </View>
                    <RouteLine from={order.fromCity} to={order.toCity} />
                    <PickupLine address={order.pickupAddress} />
                    <View style={styles.personRow}>
                      <Avatar name={order.passenger?.fullName} size={40} />
                      <Text style={styles.personName} numberOfLines={1}>{name}</Text>
                      <View style={styles.fact}>
                        <MaterialCommunityIcons name="car-seat" size={18} color={colors.sheetTextSecondary} />
                        <Text style={styles.factText}>{order.seats}</Text>
                      </View>
                      {order.baggage ? (
                        <View style={styles.fact}>
                          <Ionicons name="briefcase-outline" size={17} color={colors.sheetTextSecondary} />
                          <Text style={styles.factText} numberOfLines={1}>{order.baggage}</Text>
                        </View>
                      ) : null}
                    </View>
                    {order.comment ? (
                      <View style={styles.comment}>
                        <Ionicons name="chatbubble-outline" size={16} color={colors.sheetTextSecondary} />
                        <Text style={styles.commentText}>{order.comment}</Text>
                      </View>
                    ) : null}
                    <View style={styles.actions}>
                      <TouchableOpacity
                        style={[styles.ghostButton, styles.flex]}
                        disabled={busy}
                        onPress={() => inviteLater(order)}
                        accessibilityRole="button"
                      >
                        <Text style={styles.ghostText}>{t("Позвать в рейс")}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.accentButton, styles.flex]}
                        disabled={busy}
                        onPress={() => {
                          acceptOrder(order.id).catch(() => null);
                        }}
                        accessibilityRole="button"
                      >
                        <Text style={styles.accentText}>{busy ? t("Минуту…") : t("Взять")}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </>
        ) : orderedTrips.length === 0 ? (
          <View style={[styles.card, styles.empty]}>
            <MaterialCommunityIcons name="road-variant" size={32} color={colors.sheetTextSecondary} />
            <Text style={styles.emptyText}>{t("Рейсов пока нет. Создайте первый кнопкой внизу.")}</Text>
          </View>
        ) : (
          orderedTrips.map((trip) => {
            const status = TRIP_STATUS[trip.status] ?? { label: trip.status, color: colors.sheetTextSecondary };
            const capacity = Number(trip.seatCapacity || 0);
            const free = Math.max(capacity - takenSeats(trip), 0);
            return (
              <TouchableOpacity
                key={trip.id}
                style={styles.card}
                onPress={() => navigation.navigate('IntercityTrip', { tripId: trip.id })}
                accessibilityRole="button"
              >
                <View style={styles.cardTop}>
                  <Text style={[styles.status, { color: status.color }]}>● {status.label}</Text>
                  <Text style={styles.when}>{whenLabel(trip.departureAt, trip.departWhenFull)}</Text>
                </View>
                <RouteLine from={trip.fromCity || '—'} to={trip.toCity || '—'} />
                <View style={styles.tripBottom}>
                  <View>
                    <SeatIcons free={free} total={capacity} />
                    <Text style={styles.freeText}>{t("Свободно {0} из {1}", [free, capacity])}</Text>
                  </View>
                  <Text style={styles.tripPrice}>
                    {Math.round(Number(trip.pricePerSeat || 0))} ₸
                    <Text style={styles.perSeat}> {" "}{t("за место")}</Text>
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })
        )}

        <DarkAlertModal
          visible={Boolean(modal)}
          title={modal?.title || ''}
          message={modal?.message || ''}
          primaryLabel={t("Понятно")}
          onPrimary={() => setModal(null)}
        />
        <OptionPickerModal
          visible={Boolean(inviteFor)}
          title={t("В какой рейс позвать?")}
          options={plannedTrips.map((trip) => ({
            value: trip.id,
            label: `${trip.fromCity} → ${trip.toCity} • ${formatIntercityDateTime(trip.departureAt)}`,
          }))}
          onSelect={(tripId) => {
            if (inviteFor) {
              inviteToTrip(tripId, inviteFor.id).catch(() => null);
            }
          }}
          selectedValue={undefined}
          onClose={() => setInviteFor(null)}
        />
      </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  tabs: {
    flexDirection: 'row',
    gap: 4,
    padding: 5,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  tab: { flex: 1, minHeight: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.accent },
  tabText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  tabTextOn: { color: colors.onAccent, fontWeight: '800' },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  activeCard: { borderColor: colors.accentBorder },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  when: { color: colors.sheetTextSecondary, fontSize: 14, fontWeight: '700' },
  price: { color: colors.accent, fontSize: 22, fontWeight: '900' },
  status: { fontSize: 14, fontWeight: '800' },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  personName: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 110 },
  factText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  comment: { flexDirection: 'row', gap: 8, marginTop: 10 },
  commentText: { flex: 1, color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  accentButton: {
    minHeight: 50,
    borderRadius: 18,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentText: { color: colors.onAccent, fontSize: 16, fontWeight: '900' },
  ghostButton: {
    minHeight: 50,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15, textAlign: 'center' },
  tripBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  freeText: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600', marginTop: 4 },
  tripPrice: { color: colors.text, fontSize: 18, fontWeight: '900' },
  perSeat: { color: colors.sheetTextSecondary, fontSize: 14, fontWeight: '600' },
  whiteButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whiteButtonText: { color: colors.textInverse, fontSize: 16, fontWeight: '900' },
}));
