import React, { useEffect, useState } from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../components/Touchable';
import { ServiceScreen } from '../components/ServiceScreen';
import { FadeInScreen } from '../components/FadeInScreen';
import { RouteLine } from '../components/Sheet/SheetParts';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/AppNavigator';
import { apiClient } from '../api/client';
import { loadAuth } from '../storage/authStorage';
import { colors, themed, themedList } from '../theme/colors';
import { t } from '../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'RideHistory'>;

interface Ride {
  id: string;
  status: string;
  fromAddress: string;
  toAddress: string;
  estimatedPrice?: number | string;
  finalPrice?: number | string;
  createdAt: string;
}

const STATUS: Record<string, { label: string; color: string }> = themed(() => ({
  SEARCHING_DRIVER: { label: t("Ищем водителя"), color: colors.accent },
  DRIVER_ASSIGNED: { label: t("Водитель едет"), color: colors.accent },
  ON_THE_WAY: { label: t("Водитель едет"), color: colors.accent },
  DRIVER_ARRIVED: { label: t("Водитель на месте"), color: colors.accent },
  IN_PROGRESS: { label: t("В пути"), color: colors.accent },
  COMPLETED: { label: t("Завершена"), color: colors.successBright },
  CANCELED: { label: t("Отменена"), color: colors.sheetTextSecondary },
}));
const ACTIVE = ['SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'ON_THE_WAY', 'DRIVER_ARRIVED', 'IN_PROGRESS'];

const MONTHS = themedList(() => ([t("янв"), t("фев"), t("мар"), t("апр"), t("мая"), t("июн"), t("июл"), t("авг"), t("сен"), t("окт"), t("ноя"), t("дек")]));
/** "15 ноя, 23:54" */
const formatWhen = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${time}`;
};

export const RideHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<'PASSENGER' | 'DRIVER'>('PASSENGER');

  useEffect(() => {
    loadAuth().then((auth) => {
      if (auth?.role && auth.role !== 'PASSENGER' && auth.role !== 'MERCHANT') {
        setRole('DRIVER');
      }
    });
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      let active = true;

      const load = async () => {
        try {
          setLoading(true);
          const res = await apiClient.get('/rides/my');
          if (active) {
            setRides(res.data);
          }
        } catch {
          if (active) {
            setRides([]);
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }
      };

      load().catch(() => {});
      return () => {
        active = false;
      };
    }, []),
  );

  const open = (item: Ride) => {
    const active = ACTIVE.includes(item.status);
    if (role === 'DRIVER') {
      if (active) {
        navigation.navigate('DriverHome');
      }
      return;
    }
    if (active) {
      navigation.navigate('PassengerHome', {});
      return;
    }
    navigation.navigate('RideDetails', { rideId: item.id });
  };

  return (
    <FadeInScreen>
      <ServiceScreen asSheet loading={loading && rides.length === 0} accentColor={colors.accent} title={t("История поездок")}>
        {rides.length === 0 ? (
          <View style={[styles.card, styles.empty]}>
            <Ionicons name="time-outline" size={30} color={colors.sheetTextSecondary} />
            <Text style={styles.emptyText}>{t("Поездок пока нет")}</Text>
          </View>
        ) : (
          <View style={[styles.card, styles.list]}>
            {rides.map((item, index) => {
              const status = STATUS[item.status] ?? { label: item.status, color: colors.sheetTextSecondary };
              const price = item.finalPrice ?? item.estimatedPrice;
              const tappable = role !== 'DRIVER' || ACTIVE.includes(item.status);
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.row, index > 0 && styles.divider]}
                  onPress={() => open(item)}
                  disabled={!tappable}
                  accessibilityRole={tappable ? 'button' : undefined}
                >
                  <View style={styles.rowTop}>
                    <View style={styles.status}>
                      <View style={[styles.dot, { backgroundColor: status.color }]} />
                      <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
                    </View>
                    <Text style={styles.when}>{formatWhen(item.createdAt)}</Text>
                  </View>
                  <View style={styles.rowBottom}>
                    <View style={styles.route}>
                      <RouteLine compact from={item.fromAddress || '—'} to={item.toAddress || '—'} />
                    </View>
                    {price != null ? <Text style={styles.price}>{Math.round(Number(price))} ₸</Text> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  list: { paddingVertical: 2 },
  row: { paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 14, fontWeight: '800' },
  when: { color: colors.sheetTextSecondary, fontSize: 14 },
  rowBottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  route: { flex: 1, minWidth: 0 },
  price: { color: colors.text, fontSize: 19, fontWeight: '900' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15 },
}));
