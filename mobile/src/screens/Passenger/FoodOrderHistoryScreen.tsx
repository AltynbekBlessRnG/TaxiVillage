import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { Ionicons } from '@expo/vector-icons';
import { ServiceScreen } from '../../components/ServiceScreen';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { colors, themed } from '../../theme/colors';

type Props = NativeStackScreenProps<RootStackParamList, 'FoodOrderHistory'>;

const statusLabels: Record<string, string> = {
  PLACED: 'Оформлен',
  ACCEPTED: 'Принят',
  PREPARING: 'Готовится',
  READY_FOR_PICKUP: 'Готов',
  SEARCHING_DRIVER: 'Ищем водителя',
  DRIVER_ASSIGNED: 'Водитель назначен',
  AT_MERCHANT: 'Водитель в заведении',
  ON_DELIVERY: 'В пути',
  DELIVERED: 'Доставлен',
  CANCELED: 'Отменён',
};

export const FoodOrderHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      apiClient
        .get('/food-orders/my')
        .then((response) => {
          if (active) setOrders(response.data || []);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <ServiceScreen
      asSheet
      accentColor={colors.food}
      title="Мои заказы"
      onBack={() => navigation.goBack()}
    >
      {loading && orders.length === 0 ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.food} />
        </View>
      ) : null}
      {!loading && orders.length === 0 ? (
        <View style={styles.emptyBlock}>
          <Ionicons name="receipt-outline" size={40} color={colors.sheetTextSecondary} />
          <Text style={styles.empty}>Заказов еды пока нет.</Text>
        </View>
      ) : null}
      {orders.map((order) => {
        const items: any[] = order.items || [];
        const dishes = items.map((item) => (item.qty > 1 ? `${item.name} × ${item.qty}` : item.name)).join(', ');
        return (
          <TouchableOpacity
            key={order.id}
            style={styles.card}
            activeOpacity={0.9}
            onPress={() => navigation.navigate('FoodOrderStatus', { orderId: order.id })}
            accessibilityRole="button"
            accessibilityLabel={`${dishes || order.merchant?.name}, ${statusLabels[order.status] || ''}, ${Math.round(Number(order.totalPrice || 0))} тенге`}
          >
            <FoodCoverArt
              seed={items[0]?.menuItemId || order.id}
              hints={[items[0]?.name, order.merchant?.name]}
              emojiSize={24}
              centered
              style={styles.thumb}
              imageStyle={styles.thumbInner}
            />
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>{dishes || order.merchant?.name || 'Заказ'}</Text>
              <View style={styles.statusRow}>
                <View style={[styles.dot, { backgroundColor: statusColor(order.status) }]} />
                <Text style={styles.status}>{statusLabels[order.status] || order.status}</Text>
                <Text style={styles.date} numberOfLines={1}> · {dayLabel(order.createdAt)}</Text>
              </View>
            </View>
            <Text style={styles.sum}>{Math.round(Number(order.totalPrice || 0))} ₸</Text>
          </TouchableOpacity>
        );
      })}
    </ServiceScreen>
  );
};

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/** "сегодня", "вчера" or "12 ноя". */
const dayLabel = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return '';
  }
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((startOfToday.getTime() - date.getTime()) / 86400000) + 1;
  if (date >= startOfToday) {
    return 'сегодня';
  }
  if (diffDays === 1) {
    return 'вчера';
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
};

/** Orange while it is moving, green once it arrived, grey when cancelled. */
const statusColor = (status?: string) =>
  status === 'DELIVERED' ? colors.successBright : status === 'CANCELED' ? colors.sheetTextSecondary : colors.food;

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  loading: { paddingVertical: 30 },
  emptyBlock: { alignItems: 'center', gap: 10, paddingVertical: 48 },
  empty: { color: colors.sheetTextSecondary, fontSize: 15 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 12,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  thumb: { width: 56, height: 56, borderRadius: 16, overflow: 'hidden' },
  thumbInner: { borderRadius: 16 },
  name: { color: colors.text, fontWeight: '800', fontSize: 16 },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  status: { color: colors.text, fontSize: 14 },
  date: { flexShrink: 1, color: colors.sheetTextSecondary, fontSize: 14 },
  sum: { color: colors.text, fontWeight: '900', fontSize: 18 },
}));
