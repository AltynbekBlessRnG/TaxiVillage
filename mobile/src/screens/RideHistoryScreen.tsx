import React, { useEffect, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TouchableOpacity } from '../components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/AppNavigator';
import { apiClient } from '../api/client';
import { loadAuth } from '../storage/authStorage';
import { colors } from '../theme/colors';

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

const statusLabels: Record<string, string> = {
  SEARCHING_DRIVER: 'Поиск',
  DRIVER_ASSIGNED: 'Едет к клиенту',
  ON_THE_WAY: 'Едет к клиенту',
  DRIVER_ARRIVED: 'Водитель прибыл',
  IN_PROGRESS: 'Вы в пути',
  COMPLETED: 'Завершена',
  CANCELED: 'Отменена',
};

export const RideHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<'PASSENGER' | 'DRIVER'>('PASSENGER');

  useEffect(() => {
    loadAuth().then((auth) => {
      if (auth?.role === 'DRIVER') {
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

  const formatDate = (value: string) => {
    const date = new Date(value);
    return date.toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const renderItem = ({ item }: { item: Ride }) => {
    const price = item.finalPrice ?? item.estimatedPrice;
    const priceStr = price != null ? `${Math.round(Number(price))} ₸` : '';
    const isActiveRide = ['SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'ON_THE_WAY', 'DRIVER_ARRIVED', 'IN_PROGRESS'].includes(item.status);

    const onPress = () => {
      if (role === 'DRIVER') {
        if (isActiveRide) {
          navigation.navigate('DriverHome');
        }
        return;
      }

      if (isActiveRide) {
        navigation.navigate('PassengerHome', {});
        return;
      }

      navigation.navigate('RideDetails', { rideId: item.id });
    };

    return (
      <TouchableOpacity
        style={styles.item}
        activeOpacity={0.85}
        onPress={onPress}
      >
        <Text style={styles.route}>{item.fromAddress} → {item.toAddress}</Text>
        <View style={styles.row}>
          <Text style={styles.status}>{statusLabels[item.status] ?? item.status}</Text>
          {priceStr ? <Text style={styles.price}>{priceStr}</Text> : null}
        </View>
        <Text style={styles.date}>{formatDate(item.createdAt)}</Text>
        <Text style={styles.openRideHint}>
          {role === 'DRIVER'
            ? isActiveRide
              ? 'Открыть активную поездку'
              : 'Поездка завершена'
            : isActiveRide
              ? 'Открыть активную поездку'
              : 'Открыть детали поездки'}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backButtonText}>← Назад</Text>
        </TouchableOpacity>
        <Text style={styles.title}>История поездок</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <Text style={styles.loadingText}>Загрузка...</Text>
        </View>
      ) : (
        <FlatList
          data={rides}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={<Text style={styles.empty}>Нет поездок</Text>}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  backButton: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  backButtonText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  title: { color: colors.text, fontSize: 22, fontWeight: '800' },
  headerSpacer: { width: 72 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: colors.textTertiary, fontSize: 15 },
  listContent: { paddingHorizontal: 16, paddingBottom: 28 },
  item: {
    padding: 18,
    marginBottom: 12,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  route: { fontSize: 16, marginBottom: 10, color: colors.text, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  status: { fontSize: 14, color: colors.textSecondary },
  price: { fontSize: 16, fontWeight: '800', color: colors.text },
  date: { fontSize: 12, color: colors.textTertiary },
  openRideHint: { marginTop: 10, fontSize: 12, color: colors.infoText, fontWeight: '600' },
  empty: { textAlign: 'center', marginTop: 40, color: colors.textTertiary, fontSize: 15 },
});
