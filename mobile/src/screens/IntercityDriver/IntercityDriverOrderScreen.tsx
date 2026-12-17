import React, { useCallback, useEffect, useState } from 'react';
import { Text } from '../../theme/Typography';
import { Linking, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createIntercitySocket } from '../../api/intercitySocket';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { Avatar, PickupLine, RoundIcon, RouteLine } from '../../components/Sheet/SheetParts';
import { splitIntercityDeparture } from '../../constants/intercity';
import { loadAuth } from '../../storage/authStorage';
import { useThreadUnread } from '../../hooks/useThreadUnread';
import { colors, themed } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityDriverOrder'>;

const statusLabels: Record<string, string> = themed(() => ({
  SEARCHING_DRIVER: t("Ищем водителя"),
  CONFIRMED: t("Подтверждено"),
  DRIVER_EN_ROUTE: t("Водитель выехал"),
  BOARDING: t("Посадка"),
  IN_PROGRESS: t("В пути"),
  COMPLETED: t("Завершено"),
  CANCELED: t("Отменено"),
}));

const nextStatusMap: Record<string, { status: string; label: string } | null> = themed(() => ({
  SEARCHING_DRIVER: null,
  CONFIRMED: { status: 'DRIVER_EN_ROUTE', label: t("Выехал к пассажиру") },
  DRIVER_EN_ROUTE: { status: 'BOARDING', label: t("Пассажир на месте") },
  BOARDING: { status: 'IN_PROGRESS', label: t("Начать поездку") },
  IN_PROGRESS: { status: 'COMPLETED', label: t("Завершить поездку") },
  COMPLETED: null,
  CANCELED: null,
}));


const statusColor = (status?: string) =>
  status === 'CANCELED'
    ? colors.dangerText
    : status === 'COMPLETED'
      ? colors.sheetTextSecondary
      : status === 'IN_PROGRESS'
        ? colors.success
        : colors.accent;

export const IntercityDriverOrderScreen: React.FC<Props> = ({ navigation, route }) => {
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [modal, setModal] = useState<{ visible: boolean; title: string; message: string }>({
    visible: false,
    title: '',
    message: '',
  });
  const { intercityUnreadByThread, refresh: refreshUnread } = useThreadUnread({ autoRefresh: false });

  const loadOrder = useCallback(async () => {
    try {
      const response = await apiClient.get(`/intercity-orders/driver/${route.params.orderId}`);
      setOrder(response.data);
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось загрузить заявку");
      setModal({
        visible: true,
        title: t("Межгород"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setLoading(false);
    }
  }, [route.params.orderId]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      refreshUnread().catch(() => null);
      loadOrder().catch(() => null);
      return undefined;
    }, [loadOrder, refreshUnread]),
  );

  useEffect(() => {
    let mounted = true;
    let socket: Socket | null = null;

    const setupSocket = async () => {
      const auth = await loadAuth();
      if (!auth?.accessToken || !mounted) {
        return;
      }
      socket = createIntercitySocket(auth.accessToken);
      socket.on('connect', () => {
        socket?.emit('join:intercity-order', { orderId: route.params.orderId });
      });
      socket.on('intercity-order:updated', (nextOrder: any) => {
        if (!mounted || nextOrder?.id !== route.params.orderId) {
          return;
        }
        setOrder(nextOrder);
        setLoading(false);
      });
    };

    setupSocket().catch(() => null);
    return () => {
      mounted = false;
      socket?.disconnect();
    };
  }, [route.params.orderId]);

  const nextAction = nextStatusMap[order?.status];
  const canCancel = ['CONFIRMED', 'DRIVER_EN_ROUTE', 'BOARDING'].includes(order?.status);

  const updateStatus = async () => {
    if (!nextAction) {
      return;
    }
    setProcessing(true);
    try {
      await apiClient.post(`/intercity-orders/${route.params.orderId}/status`, {
        status: nextAction.status,
      });
      await loadOrder();
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось обновить статус заявки");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setProcessing(false);
    }
  };

  const cancelOrder = async () => {
    setConfirmCancel(false);
    setProcessing(true);
    try {
      await apiClient.post(`/intercity-orders/${route.params.orderId}/driver-cancel`);
      navigation.goBack();
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось отменить заявку");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setProcessing(false);
    }
  };

  const when = splitIntercityDeparture(order?.departureAt);
  const name = order?.passenger?.fullName || order?.passenger?.user?.phone || t("Пассажир");
  const phone = order?.passenger?.user?.phone;
  const unread = intercityUnreadByThread[`ORDER:${route.params.orderId}`] ?? 0;
  const seats = Number(order?.seats || 1);

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      loading={loading}
      accentColor={colors.accent}
      title={t("Заявка")}
      footer={
        canCancel || nextAction ? (
          <View style={styles.footerRow}>
            {canCancel ? (
              <TouchableOpacity
                style={styles.cancelButton}
                disabled={processing}
                onPress={() => setConfirmCancel(true)}
                accessibilityRole="button"
              >
                <Text style={styles.cancelText}>{t("Отменить")}</Text>
              </TouchableOpacity>
            ) : null}
            {nextAction ? (
              <TouchableOpacity
                style={[styles.accentButton, processing && styles.dimmed]}
                disabled={processing}
                onPress={() => {
                  updateStatus().catch(() => null);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.accentText}>{processing ? t("Минуту…") : nextAction.label}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : undefined
      }
    >
      <View style={styles.card}>
        <Text style={[styles.status, { color: statusColor(order?.status) }]}>
          ● {statusLabels[order?.status] || t("Межгород")}
        </Text>
        <RouteLine from={order?.fromCity || '—'} to={order?.toCity || '—'} fromNote={`${when.time}, ${when.day}`} />
        <View style={styles.facts}>
          <View style={styles.fact}>
            <MaterialCommunityIcons name="car-seat" size={18} color={colors.sheetTextSecondary} />
            <Text style={styles.factText}>
              {seats} {seats === 1 ? t("место") : seats < 5 ? t("места") : t("мест")}
            </Text>
          </View>
          {order?.baggage ? (
            <View style={styles.fact}>
              <Ionicons name="briefcase-outline" size={17} color={colors.sheetTextSecondary} />
              <Text style={styles.factText} numberOfLines={1}>{order.baggage}</Text>
            </View>
          ) : null}
          <Text style={styles.price}>{Math.round(Number(order?.price || 0))} ₸</Text>
        </View>
      </View>

      <View style={[styles.card, styles.pickupCard]}>
        <PickupLine
          address={order?.pickupAddress}
          lat={order?.pickupLat}
          lng={order?.pickupLng}
          city={order?.fromCity}
          withRoute
        />
        {order?.comment ? (
          <View style={styles.comment}>
            <Ionicons name="chatbubble-outline" size={16} color={colors.sheetTextSecondary} />
            <Text style={styles.commentText}>{order.comment}</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.card, styles.personRow]}>
        <Avatar name={order?.passenger?.fullName} size={48} />
        <View style={styles.flex}>
          <Text style={styles.personName} numberOfLines={1}>{name}</Text>
          {phone ? <Text style={styles.personSub}>{phone}</Text> : null}
        </View>
        <TouchableOpacity
          onPress={() =>
            navigation.navigate('IntercityChat', {
              threadType: 'ORDER',
              threadId: route.params.orderId,
              title: t("Чат по заявке"),
            })
          }
          accessibilityRole="button"
          accessibilityLabel={unread > 0 ? t("Чат с пассажиром, новых: {0}", [unread]) : t("Чат с пассажиром")}
        >
          <RoundIcon name="chatbubble-outline" />
          {unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{Math.min(unread, 99)}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
        {phone ? (
          <TouchableOpacity
            onPress={() => Linking.openURL(`tel:${phone}`).catch(() => null)}
            accessibilityRole="button"
            accessibilityLabel={t("Позвонить пассажиру {0}", [phone])}
          >
            <RoundIcon name="call-outline" accent />
          </TouchableOpacity>
        ) : null}
      </View>

      <DarkAlertModal
        visible={confirmCancel}
        title={t("Отменить заявку?")}
        message={t("Пассажир увидит, что вы отказались, и заявка снова станет видна другим водителям.")}
        primaryLabel={t("Отменить заявку")}
        secondaryLabel={t("Не отменять")}
        primaryVariant="danger"
        onPrimary={() => {
          cancelOrder().catch(() => null);
        }}
        onSecondary={() => setConfirmCancel(false)}
      />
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
  dimmed: { opacity: 0.55 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  status: { fontSize: 14, fontWeight: '800', marginBottom: 12 },
  facts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  factText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  price: { marginLeft: 'auto', color: colors.accent, fontSize: 18, fontWeight: '900' },
  pickupCard: { paddingTop: 4 },
  comment: { flexDirection: 'row', gap: 8, marginTop: 12 },
  commentText: { flex: 1, color: colors.textMuted, fontSize: 15, lineHeight: 21 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  personName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  personSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  badge: {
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
  badgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  footerRow: { flexDirection: 'row', gap: 10 },
  cancelButton: {
    minHeight: 56,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  cancelText: { color: colors.dangerText, fontSize: 15, fontWeight: '800' },
  accentButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  accentText: { color: colors.onAccent, fontSize: 16, fontWeight: '900' },
}));
