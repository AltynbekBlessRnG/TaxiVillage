import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '../../theme/Typography';
import { Linking, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createIntercitySocket } from '../../api/intercitySocket';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { Avatar, PickupLine, RoundIcon, RouteLine } from '../../components/Sheet/SheetParts';
import { plural } from '../../utils/plural';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { formatTripCar, splitIntercityDeparture } from '../../constants/intercity';
import { loadAuth } from '../../storage/authStorage';
import { useThreadUnread } from '../../hooks/useThreadUnread';
import { saveNotificationToInbox } from '../../storage/notificationsInbox';
import { colors, themed } from '../../theme/colors';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityOrderStatus'>;

const statusLabels: Record<string, string> = themed(() => ({
  SEARCHING_DRIVER: t("Ищем водителя"),
  CONFIRMED: t("Водитель найден"),
  DRIVER_EN_ROUTE: t("Водитель выехал"),
  BOARDING: t("Посадка"),
  IN_PROGRESS: t("В пути"),
  COMPLETED: t("Завершено"),
  CANCELED: t("Отменено"),
}));

export const IntercityOrderStatusScreen: React.FC<Props> = ({ navigation, route }) => {
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [modal, setModal] = useState<{ visible: boolean; title: string; message: string }>({
    visible: false,
    title: '',
    message: '',
  });
  const { intercityUnreadByThread, refresh: refreshThreadUnread } = useThreadUnread({ autoRefresh: false });
  const knownInviteIdsRef = useRef<Set<string>>(new Set());
  const lastStatusRef = useRef<string | null>(null);

  const loadOrder = useCallback(() => {
    return apiClient
      .get(`/intercity-orders/${route.params.orderId}`)
      .then((response) => setOrder(response.data))
      .finally(() => setLoading(false));
  }, [route.params.orderId]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      refreshThreadUnread().catch(() => null);
      loadOrder().catch(() => null);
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
        socket?.emit('join:intercity-order', { orderId: route.params.orderId });
      });
      socket.on('intercity-order:updated', (nextOrder: any) => {
        if (!isMounted || nextOrder?.id !== route.params.orderId) {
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
  }, [route.params.orderId]);

  useEffect(() => {
    if (!order?.id) {
      return;
    }

    const currentStatus = typeof order.status === 'string' ? order.status : null;
    if (currentStatus && lastStatusRef.current && lastStatusRef.current !== currentStatus) {
      void saveNotificationToInbox({
        id: `intercity-order-status:${order.id}:${currentStatus}`,
        title: t("Статус межгорода"),
        body: t("Заявка: {0}", [statusLabels[currentStatus] || currentStatus]),
        data: { type: 'INTERCITY_ORDER_STATUS', orderId: order.id },
        source: 'local',
      });
    }
    if (currentStatus) {
      lastStatusRef.current = currentStatus;
    }

    const invites = Array.isArray(order.invites) ? order.invites : [];
    for (const invite of invites) {
      const inviteId = typeof invite?.id === 'string' ? invite.id : null;
      if (!inviteId || knownInviteIdsRef.current.has(inviteId)) {
        continue;
      }
      knownInviteIdsRef.current.add(inviteId);
      if (invite.status === 'PENDING') {
        const routeText = `${invite?.trip?.fromCity || '-'} -> ${invite?.trip?.toCity || '-'}`;
        void saveNotificationToInbox({
          id: `intercity-trip-invite:${inviteId}`,
          title: t("Приглашение в рейс"),
          body: t("{0} приглашает: {1}", [invite?.trip?.driver?.fullName || 'Водитель', routeText]),
          data: { type: 'INTERCITY_TRIP_INVITE', orderId: order.id, inviteId },
          source: 'local',
        });
      }
    }
  }, [order]);

  // Same tree as the loaded screen, so the sheet stays put when data lands.
  if (loading) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.accent} title={t("Моя заявка")} />
      </FadeInScreen>
    );
  }

  const canCancel = ['SEARCHING_DRIVER', 'CONFIRMED', 'DRIVER_EN_ROUTE'].includes(order?.status);
  const pendingInvite = Array.isArray(order?.invites)
    ? order.invites.find((invite: any) => invite.status === 'PENDING')
    : null;

  const cancelOrder = async () => {
    try {
      setCancelling(true);
      await apiClient.post(`/intercity-orders/${route.params.orderId}/cancel`);
      await loadOrder();
      navigation.navigate('PassengerHome', {});
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось отменить заявку");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setCancelling(false);
    }
  };

  const acceptInvite = async (inviteId: string) => {
    try {
      const response = await apiClient.post(`/intercity-trips/invites/${inviteId}/accept`);
      navigation.replace('IntercityTripStatus', { bookingId: response.data.id });
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось принять приглашение");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    }
  };

  const declineInvite = async (inviteId: string) => {
    try {
      await apiClient.post(`/intercity-trips/invites/${inviteId}/decline`);
      await loadOrder();
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось отклонить приглашение");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    }
  };

  const when = splitIntercityDeparture(order?.departureAt);
  const seats = Number(order?.seats || 1);
  const chatUnread = order ? intercityUnreadByThread[`ORDER:${order.id}`] ?? 0 : 0;
  const statusColor =
    order?.status === 'CANCELED' ? colors.dangerText : order?.status === 'COMPLETED' ? colors.successText : colors.accent;
  const inviteWhen = splitIntercityDeparture(pendingInvite?.trip?.departureAt);

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      accentColor={colors.accent}
      title={t("Моя заявка")}
      onBack={() => navigation.navigate('PassengerHome', {})}
      footer={
        canCancel ? (
          <TouchableOpacity
            style={styles.ghostButton}
            activeOpacity={0.9}
            disabled={cancelling}
            onPress={() => cancelOrder().catch(() => null)}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{cancelling ? t("Отменяем…") : t("Отменить заявку")}</Text>
          </TouchableOpacity>
        ) : undefined
      }
    >
      <View style={styles.card}>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={[styles.statusText, { color: statusColor }]}>
            {statusLabels[order?.status] || t("Статус обновляется")}
          </Text>
        </View>
        <RouteLine
          from={order?.fromCity || '—'}
          to={order?.toCity || '—'}
          fromNote={`${when.time}, ${when.day}`}
        />
        {order?.pickupAddress ? <PickupLine address={order.pickupAddress} /> : null}
        <View style={styles.factsRow}>
          <View style={styles.fact}>
            <MaterialCommunityIcons name="car-seat" size={18} color={colors.sheetTextSecondary} />
            <Text style={styles.factText}>{seats} {plural(seats, [t("место"), t("места"), t("мест")])}</Text>
          </View>
          {order?.baggage ? (
            <View style={styles.fact}>
              <Ionicons name="bag-handle-outline" size={18} color={colors.sheetTextSecondary} />
              <Text style={styles.factText}>{order.baggage}</Text>
            </View>
          ) : null}
          <Text style={styles.price}>
            {Math.round(Number(order?.price || 0))} ₸<Text style={styles.priceUnit}> {" "}{t("за место")}</Text>
          </Text>
        </View>
        {order?.comment ? <Text style={styles.comment}>«{order.comment}»</Text> : null}
      </View>

      {pendingInvite ? (
        <>
          <Text style={styles.section}>{t("Вас зовут в рейс")}</Text>
          <View style={styles.card}>
            <View style={styles.personRow}>
              <Avatar name={pendingInvite.trip?.driver?.fullName} />
              <View style={styles.flex}>
                <Text style={styles.personName} numberOfLines={1}>
                  {pendingInvite.trip?.driver?.fullName || pendingInvite.trip?.driver?.user?.phone || t("Водитель")}
                </Text>
                <Text style={styles.personSub} numberOfLines={1}>
                  {formatTripCar(pendingInvite.trip) || t("Авто не указано")}
                </Text>
                <Text style={styles.personSub}>{`${inviteWhen.time}, ${inviteWhen.day}`}</Text>
                <VerifiedBadge verified={pendingInvite.trip?.driver?.documentsVerified} />
              </View>
              {/* The driver's offer is for the whole request, not per seat. */}
              <View style={styles.invitePriceBlock}>
                <Text style={styles.invitePrice}>{Math.round(Number(pendingInvite.priceOffered || 0))} ₸</Text>
                <Text style={styles.priceUnit}>{t("за {0} {1}", [seats, plural(seats, ['место', 'места', 'мест'])])}</Text>
              </View>
            </View>
            <View style={styles.inviteActions}>
              <TouchableOpacity
                style={[styles.inviteButton, styles.inviteAccept]}
                activeOpacity={0.9}
                onPress={() => acceptInvite(pendingInvite.id).catch(() => null)}
                accessibilityRole="button"
              >
                <Text style={styles.inviteAcceptText}>{t("Еду")}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.inviteButton, styles.inviteDecline]}
                activeOpacity={0.9}
                onPress={() => declineInvite(pendingInvite.id).catch(() => null)}
                accessibilityRole="button"
              >
                <Text style={styles.ghostButtonText}>{t("Не подходит")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      ) : null}

      {order?.driver ? (
        <View style={[styles.card, styles.personRow]}>
          <Avatar name={order.driver.fullName} size={48} />
          <View style={styles.flex}>
            <Text style={styles.personName} numberOfLines={1}>
              {order.driver.fullName || order.driver.user?.phone || t("Водитель")}
            </Text>
            <Text style={styles.personSub} numberOfLines={1}>
              {[formatTripCar({ driver: order.driver }), order.driver.car?.plateNumber].filter(Boolean).join(' · ') ||
                t("Авто не указано")}
            </Text>
            <VerifiedBadge verified={order.driver.documentsVerified} />
          </View>
          <TouchableOpacity
            onPress={() =>
              navigation.navigate('IntercityChat', {
                threadType: 'ORDER',
                threadId: order.id,
                title: t("Чат по заявке"),
              })
            }
            accessibilityRole="button"
            accessibilityLabel={chatUnread > 0 ? t("Чат с водителем, новых: {0}", [chatUnread]) : t("Чат с водителем")}
          >
            <RoundIcon name="chatbubble-outline" />
            {chatUnread > 0 ? (
              <View style={styles.unread}>
                <Text style={styles.unreadText}>{Math.min(chatUnread, 99)}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
          {order.driver.user?.phone ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${order.driver.user.phone}`).catch(() => null)}
              accessibilityRole="button"
              accessibilityLabel={t("Позвонить водителю {0}", [order.driver.user.phone])}
            >
              <RoundIcon name="call-outline" accent />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <DarkAlertModal
        visible={modal.visible}
        title={modal.title}
        message={modal.message}
        primaryLabel={t("Понятно")}
        onPrimary={() => setModal({ visible: false, title: '', message: '' })}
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
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 16, fontWeight: '800' },
  factsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 18,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  factText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  price: { marginLeft: 'auto', color: colors.accent, fontSize: 18, fontWeight: '900' },
  comment: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 10 },
  section: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 4, marginBottom: 10 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  personSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  priceUnit: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  invitePriceBlock: { alignItems: 'flex-end' },
  invitePrice: { color: colors.accent, fontSize: 22, fontWeight: '900' },
  inviteActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  inviteButton: { flex: 1, minHeight: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  inviteAccept: { backgroundColor: colors.accent },
  inviteAcceptText: { color: colors.onAccent, fontSize: 16, fontWeight: '900' },
  inviteDecline: { backgroundColor: colors.sheetRaised },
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
