import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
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
import { RoundIcon, RouteLine, StepProgress, type ProgressStep } from '../../components/Sheet/SheetParts';
import { showAlert } from '../../components/AppAlert';
import { colors, themed } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'FoodDeliveries'>;

const STEPS: ProgressStep[] = [
  { icon: 'checkmark', label: 'Принят' },
  { icon: 'storefront-outline', label: 'В заведении' },
  { icon: 'bicycle-outline', label: 'Везу' },
  { icon: 'flag-outline', label: 'Отдал' },
];
const STEP_OF: Record<string, number> = { DRIVER_ASSIGNED: 0, AT_MERCHANT: 1, ON_DELIVERY: 2, DELIVERED: 3 };
const payLabel = (method?: string) => (method === 'KASPI_TRANSFER' ? 'Перевод Kaspi' : 'Наличными');

const nextStatus: Record<string, { status: string; label: string } | undefined> = {
  DRIVER_ASSIGNED: { status: 'AT_MERCHANT', label: 'Я в заведении' },
  AT_MERCHANT: { status: 'ON_DELIVERY', label: 'Заказ забран' },
  ON_DELIVERY: { status: 'DELIVERED', label: 'Заказ доставлен' },
};

export const FoodDeliveriesScreen: React.FC<Props> = () => {
  const [available, setAvailable] = useState<any[]>([]);
  const [current, setCurrent] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const [availableResponse, currentResponse] = await Promise.all([
        apiClient.get('/driver/food-deliveries/available'),
        apiClient.get('/driver/food-deliveries/current'),
      ]);
      setAvailable(availableResponse.data || []);
      setCurrent(currentResponse.data || null);
    } catch (error: any) {
      const message = error?.response?.data?.message;
      if (message) {
        showAlert('Доставка недоступна', Array.isArray(message) ? message.join(', ') : message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => null);
      // The socket announces new deliveries but not ones another courier or
      // the restaurant's own courier took, so the list still needs a refresh.
      const timer = setInterval(() => load().catch(() => null), 15_000);
      return () => clearInterval(timer);
    }, [load]),
  );

  useEffect(() => {
    let socket: Socket | null = null;
    let active = true;
    loadAuth()
      .then((auth) => {
        if (!auth?.accessToken || !active) return;
        socket = createFoodOrdersSocket(auth.accessToken);
        socket.on('food-delivery:available', () => load().catch(() => null));
        socket.on('food-order:updated', () => load().catch(() => null));
      })
      .catch(() => null);
    return () => {
      active = false;
      socket?.disconnect();
    };
  }, [load]);

  const claim = async (orderId: string) => {
    setActionLoading(true);
    try {
      await apiClient.post(`/driver/food-deliveries/${orderId}/claim`);
      await load();
    } catch (error: any) {
      const message =
        error?.response?.data?.message || 'Доставку уже забрал другой курьер.';
      showAlert('Не удалось принять', Array.isArray(message) ? message.join(', ') : message);
      await load();
    } finally {
      setActionLoading(false);
    }
  };

  const advance = async () => {
    const next = nextStatus[current?.status];
    if (!next) return;
    setActionLoading(true);
    try {
      await apiClient.post(`/driver/food-deliveries/${current.id}/status`, {
        status: next.status,
      });
      await load();
    } catch (error: any) {
      const message = error?.response?.data?.message || 'Не удалось обновить статус.';
      showAlert('Ошибка', Array.isArray(message) ? message.join(', ') : message);
    } finally {
      setActionLoading(false);
    }
  };

  const openRoute = (order: any, toCustomer: boolean) => {
    const lat = toCustomer ? order.deliveryLat : order.merchant?.lat;
    const lng = toCustomer ? order.deliveryLng : order.merchant?.lng;
    const query =
      lat != null && lng != null
        ? `${lat},${lng}`
        : encodeURIComponent(
            toCustomer ? order.deliveryAddress : order.merchant?.address || order.merchant?.name,
          );
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${query}`).catch(
      () => null,
    );
  };

  const Facts: React.FC<{ order: any }> = ({ order }) => (
    <View style={styles.facts}>
      <View style={styles.fact}>
        <Ionicons name="wallet-outline" size={18} color={colors.sheetTextSecondary} />
        <Text style={styles.factText}>{payLabel(order.paymentMethod)}</Text>
      </View>
      {order.distanceToMerchantKm != null ? (
        <View style={styles.fact}>
          <Ionicons name="navigate-outline" size={17} color={colors.sheetTextSecondary} />
          <Text style={styles.factText}>{Number(order.distanceToMerchantKm).toFixed(1)} км до заведения</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      loading={loading}
      accentColor={colors.food}
      title="Доставка еды"
      footer={
        current && nextStatus[current.status] ? (
          <TouchableOpacity
            style={[styles.foodButton, actionLoading && styles.dimmed]}
            onPress={advance}
            disabled={actionLoading}
            accessibilityRole="button"
          >
            <Text style={styles.foodButtonText}>
              {actionLoading ? 'Обновляем…' : nextStatus[current.status]!.label}
            </Text>
          </TouchableOpacity>
        ) : undefined
      }
    >
      {current ? (
        <>
          <View style={styles.card}>
            <View style={styles.head}>
              <Ionicons name="storefront-outline" size={22} color={colors.foodText} />
              <Text style={styles.merchant} numberOfLines={1}>{current.merchant?.name || 'Заведение'}</Text>
              <Text style={styles.payout}>{Math.round(Number(current.driverPayout || 0))} ₸</Text>
            </View>
            <StepProgress steps={STEPS} current={STEP_OF[current.status] ?? 0} color={colors.food} />
          </View>
          <View style={styles.card}>
            <RouteLine compact from={current.merchant?.address || 'Адрес уточняется'} to={current.deliveryAddress || '—'} />
            <Facts order={current} />
            <View style={styles.contactRow}>
              <TouchableOpacity
                style={styles.routeChip}
                onPress={() => openRoute(current, current.status === 'ON_DELIVERY')}
                accessibilityRole="button"
              >
                <Ionicons name="navigate-outline" size={18} color={colors.text} />
                <Text style={styles.routeChipText}>
                  {current.status === 'ON_DELIVERY' ? 'Маршрут к клиенту' : 'Маршрут к заведению'}
                </Text>
              </TouchableOpacity>
              {current.passengerPhoneSnapshot ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`tel:${current.passengerPhoneSnapshot}`).catch(() => null)}
                  accessibilityRole="button"
                  accessibilityLabel="Позвонить клиенту"
                >
                  <RoundIcon name="call-outline" accent />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </>
      ) : (
        <>
          <Text style={styles.hint}>Сумма за доставку видна до того, как вы примете заказ.</Text>
          {available.length === 0 ? (
            <View style={[styles.card, styles.empty]}>
              <Ionicons name="restaurant-outline" size={30} color={colors.sheetTextSecondary} />
              <Text style={styles.emptyText}>Заказов пока нет</Text>
            </View>
          ) : (
            available.map((order) => (
              <View key={order.id} style={styles.card}>
                <View style={styles.head}>
                  <Ionicons name="storefront-outline" size={22} color={colors.foodText} />
                  <Text style={styles.merchant} numberOfLines={1}>{order.merchant?.name}</Text>
                  <Text style={styles.payout}>{Math.round(Number(order.driverPayout || 0))} ₸</Text>
                </View>
                <RouteLine compact from={order.merchant?.address || 'Адрес уточняется'} to={order.deliveryAddress || '—'} />
                <Facts order={order} />
                <TouchableOpacity
                  style={[styles.foodButton, styles.cardButton, actionLoading && styles.dimmed]}
                  onPress={() => claim(order.id)}
                  disabled={actionLoading}
                  accessibilityRole="button"
                >
                  <Text style={styles.foodButtonText}>{actionLoading ? 'Принимаем…' : 'Принять доставку'}</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </>
      )}
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  dimmed: { opacity: 0.55 },
  hint: { color: colors.sheetTextSecondary, fontSize: 15, lineHeight: 21, marginBottom: 12, paddingHorizontal: 4 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  merchant: { flex: 1, color: colors.text, fontSize: 19, fontWeight: '900' },
  payout: { color: colors.foodText, fontSize: 24, fontWeight: '900' },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  factText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  routeChip: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetRaised,
  },
  routeChipText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  foodButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.food,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardButton: { marginTop: 14, minHeight: 52 },
  foodButtonText: { color: colors.onFood, fontSize: 16, fontWeight: '900' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15 },
}));
