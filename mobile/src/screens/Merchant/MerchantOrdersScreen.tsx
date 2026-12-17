import React, { useCallback, useEffect, useState } from 'react';
import { Text } from '../../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createFoodOrdersSocket } from '../../api/socket';
import { loadAuth } from '../../storage/authStorage';
import { ServiceScreen } from '../../components/ServiceScreen';
import { showAlert } from '../../components/AppAlert';
import { colors, themed } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'MerchantOrders'>;

type OrderAction = {
  status: string;
  label: string;
  kind: 'primary' | 'secondary';
  /** Asked before an action that can't be undone. */
  confirm?: { title: string; message: string; button: string };
};

const FIND_COURIER: OrderAction = themed(() => ({
  status: 'SEARCHING_DRIVER',
  label: t("Курьер приложения"),
  kind: 'primary',
}));
const OWN_COURIER: OrderAction = themed(() => ({
  status: 'ON_DELIVERY',
  label: t("Свой курьер"),
  kind: 'secondary',
  confirm: {
    title: t("Отдать своему курьеру?"),
    message:
      t("Заказ повезёт ваш курьер, курьеры приложения его больше не увидят. Плата за доставку остаётся вам. Отменить это нельзя."),
    button: 'Отдать',
  },
}));

/**
 * What the merchant can do next. A ready order goes either to one of our
 * couriers or to the merchant's own; while we are still searching, the
 * merchant can give up waiting and send it with their own.
 */
function orderActions(order: any): OrderAction[] {
  switch (order.status) {
    case 'PLACED':
      return [{ status: 'ACCEPTED', label: t("Принять заказ"), kind: 'primary' }];
    case 'ACCEPTED':
      return [{ status: 'PREPARING', label: t("Начать готовить"), kind: 'primary' }];
    case 'PREPARING':
    case 'READY_FOR_PICKUP':
      return [FIND_COURIER, OWN_COURIER];
    case 'SEARCHING_DRIVER':
      return [OWN_COURIER];
    case 'ON_DELIVERY':
      return order.ownCourier
        ? [
            {
              status: 'DELIVERED',
              label: t("Заказ доставлен"),
              kind: 'primary',
              confirm: {
                title: t("Заказ доставлен?"),
                message: t("Отметьте, только когда клиент получил заказ."),
                button: 'Доставлен',
              },
            },
          ]
        : [];
    default:
      return [];
  }
}

const statusLabels: Record<string, string> = themed(() => ({
  PLACED: t("Новый заказ"),
  ACCEPTED: t("Принят"),
  PREPARING: t("Готовится"),
  READY_FOR_PICKUP: t("Готов к выдаче"),
  SEARCHING_DRIVER: t("Ищем водителя"),
  DRIVER_ASSIGNED: t("Водитель назначен"),
  AT_MERCHANT: t("Водитель в заведении"),
  ON_DELIVERY: t("Передан курьеру приложения"),
  DELIVERED: t("Доставлен"),
  CANCELED: t("Отменен"),
}));

type Tab = 'new' | 'active' | 'done';
const TAB_OF = (status: string): Tab =>
  status === 'PLACED' ? 'new' : status === 'DELIVERED' || status === 'CANCELED' ? 'done' : 'active';
const dotColor = (status: string) =>
  status === 'PLACED'
    ? colors.food
    : status === 'DELIVERED'
      ? colors.successBright
      : status === 'CANCELED'
        ? colors.sheetTextSecondary
        : colors.warning;
/** "2 мин назад", "1 ч назад", or the date. */
const ago = (value?: string) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return '';
  }
  const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60_000));
  if (minutes < 60) {
    return t("{0} мин назад", [minutes]);
  }
  if (minutes < 24 * 60) {
    return t("{0} ч назад", [Math.round(minutes / 60)]);
  }
  const months = [t("янв"), t("фев"), t("мар"), t("апр"), t("мая"), t("июн"), t("июл"), t("авг"), t("сен"), t("окт"), t("ноя"), t("дек")];
  return `${date.getDate()} ${months[date.getMonth()]}`;
};

export const MerchantOrdersScreen: React.FC<Props> = ({ navigation, route }) => {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);

  const loadOrders = useCallback(() =>
    apiClient
      .get('/merchants/orders/me')
      .then((response) => setOrders(response.data))
      .finally(() => setLoading(false)), []);

  useEffect(() => {
    loadOrders().catch(() => null);
  }, [loadOrders]);

  useFocusEffect(
    useCallback(() => {
      loadOrders().catch(() => null);
      return undefined;
    }, [loadOrders]),
  );

  useEffect(() => {
    let isMounted = true;
    let socket: Socket | null = null;

    const setupSocket = async () => {
      const auth = await loadAuth();
      if (!auth?.accessToken || !isMounted) {
        return;
      }

      socket = createFoodOrdersSocket(auth.accessToken);

      const reloadOrders = () => {
        loadOrders().catch(() => null);
      };

      socket.on('food-order:created', reloadOrders);
      socket.on('food-order:updated', reloadOrders);
    };

    setupSocket().catch(() => null);

    return () => {
      isMounted = false;
      socket?.disconnect();
    };
  }, [loadOrders]);

  const advanceStatus = async (orderId: string, nextStatus: string) => {
    // One request per order at a time, so a double tap can't send two.
    if (busyOrderId) {
      return;
    }
    setBusyOrderId(orderId);
    try {
      await apiClient.post(`/food-orders/${orderId}/status`, { status: nextStatus });
      await loadOrders();
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось обновить статус");
      showAlert(t("Ошибка"), Array.isArray(message) ? message.join(', ') : message);
    } finally {
      setBusyOrderId(null);
    }
  };

  const runAction = (orderId: string, action: OrderAction) => {
    if (!action.confirm) {
      advanceStatus(orderId, action.status).catch(() => null);
      return;
    }
    showAlert(action.confirm.title, action.confirm.message, [
      { text: t("Назад"), style: 'cancel' },
      {
        text: action.confirm.button,
        onPress: () => {
          advanceStatus(orderId, action.status).catch(() => null);
        },
      },
    ]);
  };

  const cancelOrder = (orderId: string) => {
    showAlert(
      t("Отменить заказ?"),
      t("Клиент сразу получит уведомление. Используйте отмену, если блюдо недоступно."),
      [
        { text: t("Назад"), style: 'cancel' },
        {
          text: t("Блюдо недоступно"),
          style: 'destructive',
          onPress: () => {
            apiClient
              .post(`/food-orders/${orderId}/cancel`, {
                reason: t("Одно или несколько блюд недоступны"),
              })
              .then(loadOrders)
              .catch((error: any) => {
                const message =
                  error?.response?.data?.message || t("Не удалось отменить заказ");
                showAlert(
                  t("Ошибка"),
                  Array.isArray(message) ? message.join(', ') : message,
                );
              });
          },
        },
      ],
    );
  };

  const counts = { new: 0, active: 0, done: 0 } as Record<Tab, number>;
  orders.forEach((order) => {
    counts[TAB_OF(order.status)] += 1;
  });
  // New orders first when there are any; otherwise what is cooking.
  const shown: Tab = tab ?? (counts.new > 0 ? 'new' : 'active');
  const visible = orders.filter((order) => TAB_OF(order.status) === shown);

  return (
    <FadeInScreen>
    <ServiceScreen
      accentColor={colors.food}
      title={t("Заказы")}
      loading={loading}
      onBack={() => navigation.goBack()}
    >
      <View style={styles.tabs}>
        {(
          [
            ['new', 'Новые'],
            ['active', 'В работе'],
            ['done', 'Готовые'],
          ] as const
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.tab, shown === key && styles.tabOn]}
            onPress={() => setTab(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: shown === key }}
          >
            <Text style={[styles.tabText, shown === key && styles.tabTextOn]}>
              {label}
              {counts[key] > 0 && key !== 'done' ? ` · ${counts[key]}` : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {visible.length === 0 ? (
        <View style={[styles.card, styles.empty]}>
          <Ionicons name="receipt-outline" size={30} color={colors.sheetTextSecondary} />
          <Text style={styles.emptyText}>
            {shown === 'new' ? t("Новых заказов нет") : shown === 'active' ? t("В работе ничего") : t("Пока пусто")}
          </Text>
        </View>
      ) : null}

      {visible.map((order) => {
        const actions = orderActions(order);
        const primary = actions.find((action) => action.kind === 'primary');
        const secondary = actions.find((action) => action.kind === 'secondary');
        const busy = busyOrderId === order.id;
        const highlighted = route.params?.orderId === order.id;
        return (
          <View key={order.id} style={[styles.card, highlighted && styles.cardHighlighted]}>
            <View style={styles.top}>
              <View style={styles.status}>
                <View style={[styles.dot, { backgroundColor: dotColor(order.status) }]} />
                <Text style={[styles.statusText, { color: dotColor(order.status) }]}>
                  {order.status === 'ON_DELIVERY' && order.ownCourier
                    ? t("У вашего курьера")
                    : statusLabels[order.status] || order.status}
                </Text>
              </View>
              <Text style={styles.ago}>{ago(order.createdAt)}</Text>
            </View>

            <View style={styles.addressRow}>
              <Ionicons name="location-outline" size={20} color={colors.foodText} />
              <View style={styles.flex}>
                <Text style={styles.address}>{order.deliveryAddress}</Text>
                <Text style={styles.client}>
                  {order.passenger?.fullName || order.passenger?.user?.phone || t("Клиент")}
                </Text>
              </View>
            </View>

            <View style={styles.items}>
              {order.items.map((item: any) => (
                <View key={item.id} style={styles.itemRow}>
                  <Text style={styles.itemName}>{item.qty} × {item.name}</Text>
                  <Text style={styles.itemPrice}>{Math.round(Number(item.price || 0) * Number(item.qty || 1))} ₸</Text>
                </View>
              ))}
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.pay}>{order.paymentMethod === 'KASPI_TRANSFER' ? t("Перевод Kaspi") : t("Наличными")}</Text>
              <Text style={styles.total}>{Math.round(Number(order.totalPrice || 0))} ₸</Text>
            </View>

            {order.status === 'SEARCHING_DRIVER' ? (
              <Text style={styles.hint}>{t("Ищем курьера. Если долго никто не берёт — отправьте своим.")}</Text>
            ) : null}

            {primary || secondary ? (
              <View style={styles.actions}>
                {secondary ? (
                  <TouchableOpacity
                    style={[styles.ghost, busy && styles.dimmed]}
                    onPress={() => runAction(order.id, secondary)}
                    disabled={busy}
                    accessibilityRole="button"
                  >
                    <Text style={styles.ghostText}>{secondary.label}</Text>
                  </TouchableOpacity>
                ) : null}
                {primary ? (
                  <TouchableOpacity
                    style={[styles.primary, busy && styles.dimmed]}
                    onPress={() => runAction(order.id, primary)}
                    disabled={busy}
                    accessibilityRole="button"
                  >
                    <Text style={styles.primaryText}>{busy ? t("Минуту…") : primary.label}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {['PLACED', 'ACCEPTED', 'PREPARING', 'SEARCHING_DRIVER'].includes(order.status) ? (
              <TouchableOpacity style={styles.cancel} onPress={() => cancelOrder(order.id)} accessibilityRole="button">
                <Text style={styles.cancelText}>{t("Отменить заказ")}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.55 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabOn: { backgroundColor: colors.food, borderColor: colors.food },
  tabText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  tabTextOn: { color: colors.onFood, fontWeight: '800' },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  cardHighlighted: { borderColor: colors.food },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 15, fontWeight: '800' },
  ago: { color: colors.sheetTextSecondary, fontSize: 14 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  address: { color: colors.text, fontSize: 16, fontWeight: '700' },
  client: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 1 },
  items: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  itemName: { flex: 1, color: colors.textMuted, fontSize: 15 },
  itemPrice: { color: colors.text, fontSize: 15, fontWeight: '700' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 },
  pay: { color: colors.sheetTextSecondary, fontSize: 14 },
  total: { color: colors.text, fontSize: 22, fontWeight: '900' },
  hint: { color: colors.warningText, fontSize: 14, lineHeight: 19, marginTop: 10 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primary: {
    flex: 1.3,
    minHeight: 50,
    borderRadius: 18,
    backgroundColor: colors.food,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  primaryText: { color: colors.onFood, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  ghost: {
    flex: 1,
    minHeight: 50,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  ghostText: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  cancel: { alignSelf: 'flex-start', paddingTop: 12 },
  cancelText: { color: colors.dangerTextStrong, fontSize: 14, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15 },
}));
