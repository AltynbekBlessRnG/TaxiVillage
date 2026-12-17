import React, { useCallback, useMemo, useState } from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { TouchableOpacity } from '../components/Touchable';
import { ServiceScreen } from '../components/ServiceScreen';
import { FadeInScreen } from '../components/FadeInScreen';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/AppNavigator';
import { useNotificationsInbox } from '../hooks/useNotificationsInbox';
import type { AppNotificationItem } from '../storage/notificationsInbox';
import { colors, themed } from '../theme/colors';
import { t, dateLocale } from '../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'Notifications'>;
type NotificationFilter = 'ALL' | 'CHAT' | 'ORDERS';

function getNotificationFilter(item: AppNotificationItem): NotificationFilter {
  const type = typeof item.data.type === 'string' ? item.data.type : null;
  if (type === 'CHAT_MESSAGE' || type === 'INTERCITY_CHAT_MESSAGE') {
    return 'CHAT';
  }
  return 'ORDERS';
}

function getDateSectionLabel(dateValue: string) {
  const date = new Date(dateValue);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return t("Сегодня");
  }

  return date.toLocaleDateString(dateLocale(), {
    day: '2-digit',
    month: 'long',
  });
}

/** An icon and its colour for what the notification is about. */
function iconFor(item: AppNotificationItem): { icon: React.ReactNode } {
  const type = typeof item.data.type === 'string' ? item.data.type : '';
  if (type.includes('CHAT')) {
    return { icon: <Ionicons name="chatbubble-outline" size={20} color={colors.accent} /> };
  }
  if (type.startsWith('INTERCITY')) {
    return { icon: <MaterialCommunityIcons name="road-variant" size={20} color={colors.accent} /> };
  }
  if (type.startsWith('FOOD')) {
    return { icon: <Ionicons name="restaurant-outline" size={20} color={colors.foodText} /> };
  }
  return { icon: <Ionicons name="car-outline" size={20} color={colors.accent} /> };
}

export const NotificationsScreen: React.FC<Props> = ({ navigation }) => {
  const { notifications, unreadCount, refresh, markRead, markAllRead, clearRead } = useNotificationsInbox();
  const [filter, setFilter] = useState<NotificationFilter>('ALL');

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => {});
    }, [refresh]),
  );

  const openNotification = async (item: (typeof notifications)[number]) => {
    await markRead(item.id).catch(() => {});

    const type = typeof item.data.type === 'string' ? item.data.type : null;
    const rideId = typeof item.data.rideId === 'string' ? item.data.rideId : null;
    const courierOrderId =
      typeof item.data.courierOrderId === 'string' ? item.data.courierOrderId : null;
    const orderId = typeof item.data.orderId === 'string' ? item.data.orderId : null;
    const bookingId = typeof item.data.bookingId === 'string' ? item.data.bookingId : null;
    const tripId = typeof item.data.tripId === 'string' ? item.data.tripId : null;
    const threadType =
      item.data.threadType === 'ORDER' || item.data.threadType === 'BOOKING' || item.data.threadType === 'TRIP'
        ? item.data.threadType
        : null;
    const threadId = typeof item.data.threadId === 'string' ? item.data.threadId : null;

    if (type === 'CHAT_MESSAGE' && rideId) {
      navigation.navigate('ChatScreen', { rideId });
      return;
    }

    if (type === 'INTERCITY_CHAT_MESSAGE' && threadType && threadId) {
      navigation.navigate('IntercityChat', { threadType, threadId });
      return;
    }

    if (type === 'INTERCITY_TRIP_INVITE' && orderId) {
      navigation.navigate('IntercityOrderStatus', { orderId });
      return;
    }

    if (type === 'INTERCITY_ORDER_STATUS' && orderId) {
      navigation.navigate('IntercityOrderStatus', { orderId });
      return;
    }

    if (type === 'INTERCITY_TRIP_STATUS' && bookingId) {
      navigation.navigate('IntercityTripStatus', { bookingId });
      return;
    }

    if (type === 'INTERCITY_TRIP_STATUS' && tripId) {
      navigation.navigate('IntercityTrip', { tripId });
      return;
    }

    if (type === 'FOOD_ORDER_STATUS' && orderId) {
      navigation.navigate('FoodOrderStatus', { orderId });
      return;
    }

    if (type === 'FOOD_ORDER_CREATED') {
      navigation.navigate('MerchantOrders');
      return;
    }

    if (
      (type === 'FOOD_DELIVERY_AVAILABLE' ||
        type === 'FOOD_DELIVERY_ASSIGNED') &&
      orderId
    ) {
      navigation.navigate('FoodDeliveries');
      return;
    }

    if (type === 'FOOD_ORDER_STALLED' && orderId) {
      navigation.navigate('FoodOrderStatus', { orderId });
      return;
    }

    if (courierOrderId || rideId) {
      navigation.navigate('PassengerHome', {});
    }
  };

  const filteredNotifications = useMemo(() => {
    if (filter === 'ALL') {
      return notifications;
    }
    return notifications.filter((item) => getNotificationFilter(item) === filter);
  }, [filter, notifications]);

  const groups = useMemo(() => {
    const result: Array<{ title: string; data: AppNotificationItem[] }> = [];
    for (const item of filteredNotifications) {
      const title = getDateSectionLabel(item.createdAt);
      const existing = result.find((group) => group.title === title);
      if (existing) {
        existing.data.push(item);
      } else {
        result.push({ title, data: [item] });
      }
    }
    return result;
  }, [filteredNotifications]);

  const hasRead = notifications.some((item) => item.readAt);

  return (
    <FadeInScreen>
      <ServiceScreen asSheet accentColor={colors.accent} title={t("Уведомления")}>
        <View style={styles.toolbar}>
          {[
            { key: 'ALL', label: t("Все") },
            { key: 'CHAT', label: t("Чаты") },
            { key: 'ORDERS', label: t("Заказы") },
          ].map((item) => (
            <TouchableOpacity
              key={item.key}
              style={[styles.chip, filter === item.key && styles.chipOn]}
              onPress={() => setFilter(item.key as NotificationFilter)}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === item.key }}
            >
              <Text style={[styles.chipText, filter === item.key && styles.chipTextOn]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
          <View style={styles.flex} />
          {hasRead ? (
            <TouchableOpacity
              style={styles.round}
              onPress={() => void clearRead()}
              accessibilityRole="button"
              accessibilityLabel={t("Убрать прочитанные")}
            >
              <Ionicons name="trash-outline" size={20} color={colors.text} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.round, unreadCount === 0 && styles.dimmed]}
            onPress={() => void markAllRead()}
            disabled={unreadCount === 0}
            accessibilityRole="button"
            accessibilityLabel={t("Прочитать все")}
          >
            <Ionicons name="checkmark-done" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>

        {groups.length === 0 ? (
          <View style={[styles.card, styles.empty]}>
            <Ionicons name="notifications-outline" size={30} color={colors.sheetTextSecondary} />
            <Text style={styles.emptyText}>{t("Пока пусто")}</Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.title}>
              <Text style={styles.day}>{group.title}</Text>
              <View style={styles.card}>
                {group.data.map((item, index) => (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.row, index > 0 && styles.divider]}
                    onPress={() => void openNotification(item)}
                    accessibilityRole="button"
                  >
                    <View style={styles.icon}>{iconFor(item).icon}</View>
                    <View style={styles.flex}>
                      <View style={styles.line}>
                        <Text style={[styles.title, !item.readAt && styles.titleUnread]} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={styles.time}>
                          {new Date(item.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                      </View>
                      {item.body ? (
                        <Text style={styles.body} numberOfLines={2}>{item.body}</Text>
                      ) : null}
                    </View>
                    {!item.readAt ? <View style={styles.unreadDot} /> : null}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))
        )}
      </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.4 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  chip: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  chipTextOn: { color: colors.onAccent, fontWeight: '800' },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  day: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '700', marginTop: 10, marginBottom: 8, marginLeft: 4 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  titleUnread: { fontWeight: '800' },
  time: { color: colors.sheetTextSecondary, fontSize: 13 },
  body: { color: colors.sheetTextSecondary, fontSize: 14, lineHeight: 19, marginTop: 2 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent, marginTop: 8 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28, marginTop: 8 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15 },
}));
