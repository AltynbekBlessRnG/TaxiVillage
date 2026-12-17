import React, { useMemo, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import {
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { ServiceScreen } from '../../components/ServiceScreen';
import { AddressField, knownPassengerAddress, type AddressValue } from '../../components/Sheet/AddressField';
import { Avatar, RouteLine } from '../../components/Sheet/SheetParts';
import { plural } from '../../utils/plural';
import { formatCancelRecord, splitIntercityDeparture } from '../../constants/intercity';
import { colors, themed } from '../../theme/colors';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityBooking'>;

export const IntercityBookingScreen: React.FC<Props> = ({ navigation, route }) => {
  const {
    tripId,
    fromCity,
    toCity,
    departureAt,
    departWhenFull,
    driverName,
    driverCancelCount,
    driverVerified,
    car,
    pricePerSeat,
    seatCapacity,
    seatsRemaining,
    stops,
    womenOnly,
    baggageSpace,
    allowAnimals,
    pickup: pickupFromSearch,
  } = route.params;
  const [loading, setLoading] = useState(false);
  const [bookingType, setBookingType] = useState<'SEAT' | 'FULL_CABIN'>('SEAT');
  const [seatsBooked, setSeatsBooked] = useState(1);
  const [comment, setComment] = useState('');
  const [pickup, setPickup] = useState<AddressValue>(() => pickupFromSearch ?? knownPassengerAddress());
  const [modal, setModal] = useState<{ visible: boolean; title: string; message: string }>({
    visible: false,
    title: '',
    message: '',
  });

  const total = useMemo(() => {
    const parsedSeats = bookingType === 'FULL_CABIN' ? seatsRemaining : seatsBooked;
    return parsedSeats * Number(pricePerSeat || 0);
  }, [bookingType, pricePerSeat, seatsBooked, seatsRemaining]);

  const createOrder = async () => {
    if (!pickup.address.trim()) {
      setModal({
        visible: true,
        title: t("Откуда вас забрать?"),
        message: t("Напишите улицу и дом или ориентир, чтобы водитель знал, куда заехать."),
      });
      return;
    }
    setLoading(true);
    try {
      const response = await apiClient.post(`/intercity-trips/${tripId}/book`, {
        bookingType,
        seatsBooked: bookingType === 'FULL_CABIN' ? seatsRemaining : seatsBooked,
        comment: comment.trim() || undefined,
        pickupAddress: pickup.address.trim(),
        pickupLat: pickup.coords?.lat,
        pickupLng: pickup.coords?.lng,
      });

      navigation.navigate('IntercityTripStatus', { bookingId: response.data.id });
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось забронировать поездку");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setLoading(false);
    }
  };

  const when = splitIntercityDeparture(departureAt);
  const maxSeats = Math.max(seatsRemaining, 1);
  const cancelRecord = formatCancelRecord(driverCancelCount);

  return (
    <ServiceScreen
      asSheet
      accentColor={colors.accent}
      title={t("Бронь")}
      onBack={() => navigation.goBack()}
      footer={
        <View style={styles.footerRow}>
          <View style={styles.flex}>
            <Text style={styles.totalLabel}>{t("Итого")}</Text>
            <Text style={styles.totalValue}>{Math.round(total)} ₸</Text>
          </View>
          <TouchableOpacity
            style={[styles.bookButton, loading && styles.bookButtonBusy]}
            activeOpacity={0.9}
            disabled={loading}
            onPress={() => {
              createOrder().catch(() => null);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.bookButtonText}>{loading ? t("Бронируем…") : t("Забронировать")}</Text>
          </TouchableOpacity>
        </View>
      }
    >
      <View style={styles.card}>
        <RouteLine
          from={fromCity}
          to={toCity}
          fromNote={departWhenFull ? t("как заполнится, с {0}", [when.time]) : `${when.time}, ${when.day}`}
        />
        {stops.length ? <Text style={styles.stops}>{t("Через {0}", [stops.join(', ')])}</Text> : null}
        <View style={styles.driverRow}>
          <Avatar name={driverName} />
          <View style={styles.flex}>
            <Text style={styles.driverName} numberOfLines={1}>{driverName}</Text>
            <Text style={styles.car} numberOfLines={1}>{car}</Text>
            <VerifiedBadge verified={driverVerified} />
          </View>
          <Text style={styles.price}>{pricePerSeat} ₸</Text>
        </View>
        {cancelRecord ? <Text style={styles.cancelRecord}>{cancelRecord}</Text> : null}
      </View>

      {/* What the trip allows, as four marks instead of a list of rows. */}
      <AddressField
        label={t("Откуда забрать")}
        value={pickup}
        onChange={setPickup}
        onLocateDenied={() =>
          setModal({ visible: true, title: t("Геолокация не разрешена"), message: t("Напишите адрес или ориентир вручную.") })
        }
      />

      <View style={[styles.card, styles.facts]}>
        <Fact icon="car-seat" family="mci" text={t("{0} из {1}\nсвободно", [seatsRemaining, seatCapacity])} lit />
        <Fact icon="bag-handle-outline" text={baggageSpace ? t("Багаж\nможно") : t("Без\nбагажа")} />
        <Fact icon="paw-outline" text={allowAnimals ? t("Животные\nможно") : t("Без\nживотных")} />
        <Fact
          icon={womenOnly ? 'woman-outline' : 'people-outline'}
          text={womenOnly ? t("Только\nженщины") : t("Салон\nобщий")}
          color={womenOnly ? colors.womenText : undefined}
        />
      </View>

      <View style={styles.modeRow}>
        {([
          ['SEAT', 'По местам'],
          ['FULL_CABIN', 'Весь салон'],
        ] as const).map(([value, label]) => {
          const active = bookingType === value;
          return (
            <TouchableOpacity
              key={value}
              style={[styles.modeChip, active && styles.modeChipActive]}
              activeOpacity={0.9}
              onPress={() => setBookingType(value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.modeText, active && styles.modeTextActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {bookingType === 'SEAT' ? (
        <View style={styles.stepperCard}>
          <Text style={styles.stepperLabel}>{t("Мест")}</Text>
          <View style={styles.stepper}>
            <TouchableOpacity
              style={[styles.stepButton, seatsBooked <= 1 && styles.stepButtonOff]}
              disabled={seatsBooked <= 1}
              onPress={() => setSeatsBooked((n) => Math.max(n - 1, 1))}
              accessibilityRole="button"
              accessibilityLabel={t("Меньше мест")}
            >
              <Ionicons name="remove" size={20} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.stepValue}>{seatsBooked}</Text>
            <TouchableOpacity
              style={[styles.stepButton, seatsBooked >= maxSeats && styles.stepButtonOff]}
              disabled={seatsBooked >= maxSeats}
              onPress={() => setSeatsBooked((n) => Math.min(n + 1, maxSeats))}
              accessibilityRole="button"
              accessibilityLabel={t("Больше мест")}
            >
              <Ionicons name="add" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <Text style={styles.cabinNote}>{t("Вся машина ваша: {0} {1}.", [seatsRemaining, plural(seatsRemaining, ['место', 'места', 'мест'])])}</Text>
      )}

      <TextInput
        style={styles.input}
        value={comment}
        onChangeText={setComment}
        placeholder={t("Комментарий водителю")}
        placeholderTextColor={colors.textTertiary}
        multiline
      />

      <DarkAlertModal
        visible={modal.visible}
        title={modal.title}
        message={modal.message}
        primaryLabel={t("Понятно")}
        onPrimary={() => setModal({ visible: false, title: '', message: '' })}
      />
    </ServiceScreen>
  );
};

const Fact: React.FC<{
  icon: string;
  text: string;
  family?: 'ion' | 'mci';
  lit?: boolean;
  color?: string;
}> = ({ icon, text, family = 'ion', lit = false, color }) => {
  const tint = color ?? (lit ? colors.accent : colors.sheetTextSecondary);
  return (
    <View style={styles.fact} accessible accessibilityLabel={text.replace('\n', ' ')}>
      {family === 'mci' ? (
        <MaterialCommunityIcons name={icon as any} size={24} color={tint} />
      ) : (
        <Ionicons name={icon as any} size={24} color={tint} />
      )}
      <Text style={styles.factText}>{text}</Text>
    </View>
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
  stops: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
    marginTop: 8,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  driverName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  car: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  price: { color: colors.accent, fontSize: 22, fontWeight: '900' },
  cancelRecord: { color: colors.warningText, fontSize: 12, fontWeight: '700', marginTop: 10 },
  facts: {
    flexDirection: 'row',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  fact: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
  },
  factText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  modeRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  modeChip: {
    flex: 1,
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  modeText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  modeTextActive: { color: colors.onAccent, fontWeight: '800' },
  stepperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 12,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  stepperLabel: { color: colors.text, fontSize: 16, fontWeight: '700' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonOff: { opacity: 0.4 },
  stepValue: { color: colors.text, fontSize: 20, fontWeight: '900', minWidth: 20, textAlign: 'center' },
  cabinNote: {
    color: colors.textMuted,
    fontSize: 15,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  input: {
    minHeight: 56,
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    color: colors.text,
    paddingHorizontal: 16,
    paddingVertical: 15,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  totalLabel: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  totalValue: { color: colors.text, fontSize: 26, fontWeight: '900' },
  bookButton: {
    flex: 1.3,
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookButtonBusy: { opacity: 0.7 },
  bookButtonText: { color: colors.onAccent, fontSize: 16, fontWeight: '900' },
}));
