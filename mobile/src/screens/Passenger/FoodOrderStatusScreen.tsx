import React, { useCallback, useEffect, useState } from 'react';
import { Text } from '../../theme/Typography';
import { Linking, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppMap, MapPin } from '../../components/map/AppMap';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createFoodOrdersSocket } from '../../api/socket';
import { loadAuth } from '../../storage/authStorage';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { Avatar, RoundIcon, StepProgress, type ProgressStep } from '../../components/Sheet/SheetParts';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { showAlert } from '../../components/AppAlert';
import { colors, themed, themedList } from '../../theme/colors';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { formatPhoneInput } from '../../utils/phone';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'FoodOrderStatus'>;

const statusLabels: Record<string, string> = themed(() => ({
  PLACED: t("Заказ оформлен"),
  ACCEPTED: t("Заведение приняло заказ"),
  PREPARING: t("Готовится"),
  READY_FOR_PICKUP: t("Готов к выдаче"),
  SEARCHING_DRIVER: t("Ищем водителя"),
  DRIVER_ASSIGNED: t("Водитель едет в заведение"),
  AT_MERCHANT: t("Водитель забирает заказ"),
  ON_DELIVERY: t("Курьер в пути"),
  DELIVERED: t("Доставлено"),
  CANCELED: t("Отменено"),
}));

/**
 * Four steps the eater cares about, not the eight the kitchen and the
 * dispatcher go through: everything between "accepted" and "on the way"
 * is cooking, whoever is fetching the bag.
 */
const FOOD_STEPS: ProgressStep[] = themedList(() => ([
  { icon: 'checkmark', label: t("Принят") },
  { icon: 'flame-outline', label: t("Готовится") },
  { icon: 'bicycle-outline', label: t("В пути") },
  { icon: 'home-outline', label: t("У вас") },
]));

const stepOf = (status?: string) => {
  switch (status) {
    case 'PLACED':
    case 'ACCEPTED':
      return 0;
    case 'ON_DELIVERY':
      return 2;
    case 'DELIVERED':
      return 3;
    default:
      return 1;
  }
};

/** Accepted, but the kitchen waits for the Kaspi invoice to be paid. */
const awaitsPayment = (order: any) =>
  order?.status === 'ACCEPTED' && order?.paymentMethod === 'KASPI_TRANSFER';

function statusLabel(order: any) {
  if (awaitsPayment(order)) {
    return t("Оплатите счёт в Kaspi");
  }
  if (order?.ownCourier && order?.status === 'ON_DELIVERY') {
    return t("Курьер заведения везёт заказ");
  }
  return statusLabels[order?.status];
}

export const FoodOrderStatusScreen: React.FC<Props> = ({ navigation, route }) => {
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const loadOrder = useCallback(() => {
    apiClient
      .get(`/food-orders/${route.params.orderId}`)
      .then((response) => setOrder(response.data))
      .finally(() => setLoading(false));
  }, [route.params.orderId]);

  const cancelOrder = () => {
    showAlert(t("Отменить заказ?"), t("Отмена доступна до принятия заведением."), [
      { text: t("Оставить"), style: 'cancel' },
      {
        text: t("Отменить"),
        style: 'destructive',
        onPress: () => {
          setActionLoading(true);
          apiClient
            .post(`/food-orders/${order.id}/cancel`, {
              reason: t("Отменено клиентом"),
            })
            .then((response) => setOrder(response.data))
            .catch((error: any) =>
              showAlert(
                t("Не удалось отменить"),
                error?.response?.data?.message || t("Попробуйте ещё раз."),
              ),
            )
            .finally(() => setActionLoading(false));
        },
      },
    ]);
  };

  const confirmReceived = () => {
    setActionLoading(true);
    apiClient
      .post(`/food-orders/${order.id}/received`)
      .then((response) => setOrder(response.data))
      .catch((error: any) =>
        showAlert(t("Не получилось"), error?.response?.data?.message || t("Попробуйте ещё раз.")),
      )
      .finally(() => setActionLoading(false));
  };

  const repeatOrder = async () => {
    setActionLoading(true);
    try {
      const key = `repeat-${order.id}-${Date.now()}`;
      const response = await apiClient.post(
        `/food-orders/${order.id}/repeat`,
        {},
        { headers: { 'Idempotency-Key': key } },
      );
      navigation.replace('FoodOrderStatus', { orderId: response.data.id });
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось повторить заказ");
      showAlert(t("Заказ не создан"), Array.isArray(message) ? message.join(', ') : message);
    } finally {
      setActionLoading(false);
    }
  };

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  useFocusEffect(
    useCallback(() => {
      loadOrder();
      return undefined;
    }, [loadOrder]),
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

      socket.on('connect', () => {
        socket?.emit('join:food-order', route.params.orderId);
      });

      socket.on('food-order:updated', (nextOrder: any) => {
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

  // Same tree as the loaded screen, so the sheet stays put when data lands.
  if (loading) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.food} title={t("Мой заказ")} />
      </FadeInScreen>
    );
  }

  // Right after ordering, the cart and the restaurant are still underneath;
  // going back into a cart that has been sent makes no sense, so go to the map.
  // From Мои заказы, back is the list.
  const leave = () => {
    const state = navigation.getState();
    const previous = state.routes[state.index - 1]?.name;
    if (previous === 'FoodOrderHistory') {
      navigation.goBack();
    } else {
      navigation.navigate('PassengerHome', { closeServiceSheet: true });
    }
  };
  const canceled = order?.status === 'CANCELED';
  const step = stepOf(order?.status);
  const items: any[] = Array.isArray(order?.items) ? order.items : [];
  const dishes = items
    .map((item) => (item.qty > 1 ? `${item.name} × ${item.qty}` : item.name))
    .join(', ');
  const driverPhone = order?.driver?.user?.phone;
  const eta = order?.merchant?.etaMinutes;

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      accentColor={colors.food}
      title={t("Мой заказ")}
      onBack={leave}
      footer={
        order?.status === 'PLACED' ? (
          <TouchableOpacity
            style={styles.ghostButton}
            activeOpacity={0.9}
            disabled={actionLoading}
            onPress={cancelOrder}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>{actionLoading ? t("Отменяем…") : t("Отменить заказ")}</Text>
          </TouchableOpacity>
        ) : order?.ownCourier && order?.status === 'ON_DELIVERY' ? (
          <TouchableOpacity
            style={styles.repeatButton}
            activeOpacity={0.9}
            disabled={actionLoading}
            onPress={confirmReceived}
            accessibilityRole="button"
          >
            <Text style={styles.repeatButtonText}>{actionLoading ? t("Минуту…") : t("Заказ получен")}</Text>
          </TouchableOpacity>
        ) : ['DELIVERED', 'CANCELED'].includes(order?.status) ? (
          <TouchableOpacity
            style={styles.repeatButton}
            activeOpacity={0.9}
            disabled={actionLoading}
            onPress={repeatOrder}
            accessibilityRole="button"
          >
            <Text style={styles.repeatButtonText}>{actionLoading ? t("Создаём…") : t("Повторить заказ")}</Text>
          </TouchableOpacity>
        ) : undefined
      }
    >
      <View style={styles.card}>
        <Text style={[styles.statusTitle, canceled && styles.statusTitleCanceled]}>
          {statusLabel(order) || t("Статус обновляется")}
        </Text>
        <Text style={styles.statusSub}>
          {[order?.merchant?.name, !canceled && step < 3 && eta ? `около ${eta} мин` : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {canceled ? (
          order?.cancellationReason ? (
            <Text style={styles.cancelReason}>{order.cancellationReason}</Text>
          ) : null
        ) : (
          <StepProgress steps={FOOD_STEPS} current={step} color={colors.food} />
        )}
      </View>

      {awaitsPayment(order) ? (
        <View style={[styles.card, styles.row]}>
          <Ionicons name="phone-portrait-outline" size={22} color={colors.foodText} />
          <View style={styles.flex}>
            <Text style={styles.value}>
              {t("Счёт на {0} ₸ придёт в Kaspi", [Math.round(Number(order.totalPrice || 0))])}
            </Text>
            <Text style={styles.personSub}>
              {order.kaspiPhone
                ? t("На номер {0}. Как оплатите, заказ начнут готовить.", [formatPhoneInput(order.kaspiPhone)])
                : t("Как оплатите, заказ начнут готовить.")}
            </Text>
          </View>
          {order.merchantPhoneSnapshot ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${order.merchantPhoneSnapshot}`).catch(() => null)}
              accessibilityRole="button"
              accessibilityLabel={t("Позвонить в заведение {0}", [order.merchantPhoneSnapshot])}
            >
              <RoundIcon name="call-outline" accent />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {order?.driver ? (
        <View style={styles.card}>
          <View style={styles.personRow}>
            <Avatar name={order.driver.fullName} size={48} />
            <View style={styles.flex}>
              <Text style={styles.personName} numberOfLines={1}>
                {order.driver.fullName || driverPhone || t("Водитель")}
              </Text>
              <Text style={styles.personSub} numberOfLines={1}>
                {order.driver.car
                  ? `${order.driver.car.make} ${order.driver.car.model} · ${order.driver.car.plateNumber}`
                  : t("Автомобиль не указан")}
              </Text>
              <VerifiedBadge verified={order.driver.documentsVerified} />
            </View>
            {driverPhone ? (
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${driverPhone}`).catch(() => null)}
                accessibilityRole="button"
                accessibilityLabel={t("Позвонить водителю {0}", [driverPhone])}
              >
                <RoundIcon name="call-outline" accent />
              </TouchableOpacity>
            ) : null}
          </View>
          {order.driver.lat != null && order.driver.lng != null ? (
            <AppMap
              style={styles.driverMap}
              initialRegion={{
                latitude: order.driver.lat,
                longitude: order.driver.lng,
                latitudeDelta: 0.025,
                longitudeDelta: 0.025,
              }}
              interactive={false}
            >
              <MapPin coordinate={{ latitude: order.driver.lat, longitude: order.driver.lng }} color={colors.food} />
              {order.deliveryLat != null && order.deliveryLng != null ? (
                <MapPin
                  coordinate={{ latitude: order.deliveryLat, longitude: order.deliveryLng }}
                  color={colors.info}
                  shape="square"
                />
              ) : null}
            </AppMap>
          ) : null}
        </View>
      ) : null}

      {order?.ownCourier ? (
        <View style={[styles.card, styles.row]}>
          <Ionicons name="bicycle-outline" size={22} color={colors.foodText} />
          <View style={styles.flex}>
            <Text style={styles.label}>{t("Везёт курьер заведения")}</Text>
            <Text style={styles.value}>{order.merchantPhoneSnapshot || t("Телефон не указан")}</Text>
          </View>
          {order.merchantPhoneSnapshot ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${order.merchantPhoneSnapshot}`).catch(() => null)}
              accessibilityRole="button"
              accessibilityLabel={t("Позвонить в заведение {0}", [order.merchantPhoneSnapshot])}
            >
              <RoundIcon name="call-outline" accent />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.card, styles.row]}>
        <Ionicons name="location-outline" size={22} color={colors.foodText} />
        <View style={styles.flex}>
          <Text style={styles.label}>{t("Куда")}</Text>
          <Text style={styles.value}>{order?.deliveryAddress || '—'}</Text>
        </View>
      </View>

      <View style={[styles.card, styles.row]}>
        <FoodCoverArt
          seed={items[0]?.menuItemId || order?.id || 'food'}
          hints={[items[0]?.name, order?.merchant?.name]}
          emojiSize={22}
          centered
          style={styles.thumb}
          imageStyle={styles.thumbInner}
        />
        <View style={styles.flex}>
          <Text style={styles.value} numberOfLines={2}>{dishes || t("Блюда")}</Text>
          <Text style={styles.personSub}>
            {order?.paymentMethod === 'KASPI_TRANSFER' ? t("Перевод Kaspi") : t("Наличными")}
            {Number(order?.discountAmount || 0) > 0 ? t(" · скидка {0} ₸", [Math.round(Number(order.discountAmount))]) : ''}
          </Text>
        </View>
        <Text style={styles.sum}>{Math.round(Number(order?.totalPrice || 0))} ₸</Text>
      </View>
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  statusTitle: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
  },
  statusTitleCanceled: {
    color: colors.dangerText,
  },
  statusSub: {
    color: colors.sheetTextSecondary,
    fontSize: 15,
    marginTop: 4,
    marginBottom: 16,
  },
  cancelReason: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 21,
    marginTop: -6,
  },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  personName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  personSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  value: { color: colors.text, fontSize: 16, fontWeight: '800' },
  sum: { color: colors.text, fontSize: 20, fontWeight: '900' },
  thumb: { width: 44, height: 44, borderRadius: 12, overflow: 'hidden' },
  thumbInner: { borderRadius: 12 },
  driverMap: {
    height: 160,
    borderRadius: 16,
    marginTop: 14,
  },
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
  repeatButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatButtonText: { color: colors.textInverse, fontSize: 16, fontWeight: '900' },
}));
