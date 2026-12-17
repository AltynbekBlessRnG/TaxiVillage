import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text } from '../../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { OptionPickerModal } from '../../components/OptionPickerModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import { Avatar, SeatIcons } from '../../components/Sheet/SheetParts';
import {
  buildIntercityDateOptions,
  formatCancelRecord,
  formatTripCar,
  splitIntercityDeparture,
} from '../../constants/intercity';
import { colors, themed, themedList } from '../../theme/colors';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { FadeInScreen } from '../../components/FadeInScreen';
import { plural } from '../../utils/plural';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityOffers'>;

const SEAT_OPTIONS = ['1', '2', '3', '4'].map((value) => ({ value, label: value }));
const PRICE_OPTIONS = themedList(() => ([
  { value: '', label: t("Любая цена") },
  ...['5000', '8000', '10000', '15000', '20000'].map((value) => ({ value, label: t("до {0} ₸", [value]) })),
]));

/** "17 ноября • вт" → "17 ноября": the chip has no room for the weekday. */
const shortDay = (label: string) => label.split(' •')[0];

export const IntercityOffersScreen: React.FC<Props> = ({ navigation, route }) => {
  const dateOptions = useMemo(() => buildIntercityDateOptions(10), []);
  const [loading, setLoading] = useState(true);
  const [offers, setOffers] = useState<any[]>([]);
  const [date, setDate] = useState(route.params.date);
  const [seats, setSeats] = useState(route.params.seats || '1');
  const [maxPrice, setMaxPrice] = useState(route.params.maxPrice || '');
  const [picker, setPicker] = useState<'date' | 'seats' | 'price' | null>(null);

  const loadOffers = useCallback(() => {
    setLoading(true);
    return apiClient
      .get('/intercity-trips/public', {
        params: {
          fromCity: route.params.fromCity,
          toCity: route.params.toCity,
          dateFrom: date,
          seatsRequired: Math.max(Number(seats || 1), 1),
          maxPrice: maxPrice ? Math.max(Number(maxPrice || 0), 0) : undefined,
        },
      })
      .then((response) => setOffers(Array.isArray(response.data) ? response.data : []))
      .catch(() => setOffers([]))
      .finally(() => setLoading(false));
  }, [date, maxPrice, route.params.fromCity, route.params.toCity, seats]);

  useEffect(() => {
    loadOffers().catch(() => null);
  }, [loadOffers]);

  // Same tree as the loaded screen, so the sheet stays put when data lands.
  if (loading) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.accent} title={`${route.params.fromCity} → ${route.params.toCity}`} />
      </FadeInScreen>
    );
  }

  const openBooking = (offer: any) =>
    navigation.navigate('IntercityBooking', {
      tripId: offer.id,
      fromCity: offer.fromCity,
      toCity: offer.toCity,
      departureAt: offer.departureAt,
      departWhenFull: Boolean(offer.departWhenFull),
      driverCancelCount: Number(offer.driverCancelCount || 0),
      driverVerified: Boolean(offer.driver?.documentsVerified),
      driverName: offer.driver?.fullName || offer.driver?.user?.phone || 'Водитель',
      car: formatTripCar(offer) || 'Авто не указано',
      pricePerSeat: String(Math.round(Number(offer.pricePerSeat || 0))),
      seatCapacity: Number(offer.seatCapacity || 0),
      seatsRemaining: Number(offer.seatsRemaining ?? offer.seatCapacity ?? 0),
      stops: Array.isArray(offer.stops) ? offer.stops : [],
      womenOnly: Boolean(offer.womenOnly),
      baggageSpace: Boolean(offer.baggageSpace),
      allowAnimals: Boolean(offer.allowAnimals),
      pickup: route.params.pickup,
    });

  const dateLabel = dateOptions.find((option) => option.value === date)?.label || date;

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      accentColor={colors.accent}
      title={`${route.params.fromCity} → ${route.params.toCity}`}
      onBack={() => navigation.goBack()}
    >
      {/* Filters as three chips: tap one, pick from a list, the list reloads. */}
      <View style={styles.filterRow}>
        <FilterChip icon="calendar-outline" label={shortDay(dateLabel)} onPress={() => setPicker('date')} />
        <FilterChip
          icon="people-outline"
          label={t("{0} {1}", [seats, plural(Number(seats), ['место', 'места', 'мест'])])}
          onPress={() => setPicker('seats')}
        />
        <FilterChip
          icon="wallet-outline"
          label={maxPrice ? t("до {0} ₸", [maxPrice]) : t("Цена")}
          onPress={() => setPicker('price')}
        />
      </View>

      {offers.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="car-outline" size={40} color={colors.sheetTextSecondary} />
          <Text style={styles.emptyTitle}>{t("На {0} рейсов нет", [shortDay(dateLabel)])}</Text>
          <Text style={styles.emptyText}>{t("Оставьте заявку — водители увидят её и позовут.")}</Text>
          <TouchableOpacity style={styles.emptyButton} activeOpacity={0.9} onPress={() => navigation.goBack()}>
            <Text style={styles.emptyButtonText}>{t("Оставить заявку")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {offers.map((offer) => {
        const free = Number(offer.seatsRemaining ?? offer.seatCapacity ?? 0);
        const total = Number(offer.seatCapacity || free);
        const when = splitIntercityDeparture(offer.departureAt);
        const driverName = offer.driver?.fullName || offer.driver?.user?.phone || t("Водитель");
        const cancelRecord = formatCancelRecord(offer.driverCancelCount);
        return (
          <TouchableOpacity
            key={offer.id}
            style={styles.offerCard}
            activeOpacity={0.92}
            onPress={() => openBooking(offer)}
            accessibilityRole="button"
            accessibilityLabel={t("{0}, {1}, {2} тенге за место, {3}, свободно {4}", [offer.departWhenFull ? 'Как заполнится' : when.time, when.day, Math.round(Number(offer.pricePerSeat || 0)), driverName, free])}
          >
            <View style={styles.topRow}>
              <View style={styles.whenBlock}>
                <Text style={[styles.timeText, offer.departWhenFull && styles.timeTextLong]}>
                  {offer.departWhenFull ? t("Как заполнится") : when.time}
                </Text>
                <Text style={styles.dayText}>
                  {offer.departWhenFull ? t("не раньше {0}, {1}", [when.day, when.time]) : when.day}
                </Text>
              </View>
              <Text style={styles.priceText}>{Math.round(Number(offer.pricePerSeat || 0))} ₸</Text>
            </View>

            <View style={styles.driverRow}>
              <Avatar name={offer.driver?.fullName} />
              <View style={styles.driverMeta}>
                <Text style={styles.driverText} numberOfLines={1}>{driverName}</Text>
                <Text style={styles.carText} numberOfLines={1}>{formatTripCar(offer) || t("Авто не указано")}</Text>
              </View>
              <View style={styles.seatBlock}>
                <SeatIcons free={free} total={total} />
                <Text style={styles.seatText}>{t("{0} свободно", [free])}</Text>
              </View>
            </View>

            {offer.womenOnly || offer.driver?.documentsVerified || cancelRecord ? (
              <View style={styles.notes}>
                {offer.womenOnly ? (
                  <View style={styles.note}>
                    <Ionicons name="woman-outline" size={16} color={colors.womenText} />
                    <Text style={[styles.noteText, { color: colors.womenText }]}>{t("Только женщины")}</Text>
                  </View>
                ) : null}
                <VerifiedBadge verified={offer.driver?.documentsVerified} />
                {cancelRecord ? <Text style={styles.cancelRecord}>{cancelRecord}</Text> : null}
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}

      <OptionPickerModal
        visible={picker === 'date'}
        title={t("Дата рейса")}
        options={dateOptions}
        selectedValue={date}
        onSelect={setDate}
        onClose={() => setPicker(null)}
      />
      <OptionPickerModal
        visible={picker === 'seats'}
        title={t("Сколько мест")}
        options={SEAT_OPTIONS}
        selectedValue={seats}
        onSelect={setSeats}
        onClose={() => setPicker(null)}
      />
      <OptionPickerModal
        visible={picker === 'price'}
        title={t("Цена за место")}
        options={PRICE_OPTIONS}
        selectedValue={maxPrice}
        onSelect={setMaxPrice}
        onClose={() => setPicker(null)}
      />
    </ServiceScreen>
    </FadeInScreen>
  );
};

const FilterChip: React.FC<{ icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }> = ({
  icon,
  label,
  onPress,
}) => (
  <TouchableOpacity style={styles.filterChip} activeOpacity={0.9} onPress={onPress} accessibilityRole="button">
    <Ionicons name={icon} size={18} color={colors.sheetTextSecondary} />
    <Text style={styles.filterText} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
);

const styles = themed(() => StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  filterText: {
    flexShrink: 1,
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 12,
    gap: 8,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '900',
    marginTop: 6,
    textAlign: 'center',
  },
  emptyText: {
    color: colors.sheetTextSecondary,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  emptyButton: {
    marginTop: 14,
    minHeight: 52,
    paddingHorizontal: 24,
    borderRadius: 18,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: {
    color: colors.onAccent,
    fontSize: 16,
    fontWeight: '900',
  },
  offerCard: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  whenBlock: {
    flex: 1,
  },
  timeText: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  timeTextLong: {
    fontSize: 22,
    letterSpacing: 0,
  },
  dayText: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginTop: 2,
  },
  priceText: {
    color: colors.accent,
    fontSize: 24,
    fontWeight: '900',
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
  },
  driverMeta: {
    flex: 1,
    minWidth: 0,
  },
  driverText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  carText: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  seatBlock: {
    alignItems: 'flex-end',
    gap: 4,
  },
  seatText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  notes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noteText: {
    fontSize: 13,
    fontWeight: '700',
  },
  cancelRecord: {
    color: colors.warningText,
    fontSize: 12,
    fontWeight: '700',
  },
}));
