import React, { useCallback, useMemo, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import {
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { OptionPickerModal } from '../../components/OptionPickerModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import { AddressField, knownPassengerAddress, type AddressValue } from '../../components/Sheet/AddressField';
import { saveNotificationToInbox } from '../../storage/notificationsInbox';
import {
  buildIntercityDateOptions,
  composeIntercityDepartureAt,
  INTERCITY_CITIES,
  INTERCITY_TIME_OPTIONS,
} from '../../constants/intercity';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityHome'>;

const seatOptions = ['1', '2', '3', '4'];
const baggageOptions = ['Без багажа', 'Ручная кладь', '1 чемодан', '2 чемодана'];

export const IntercityHomeScreen: React.FC<Props> = ({ navigation }) => {
  const dateOptions = useMemo(() => buildIntercityDateOptions(10), []);
  const defaultDate = dateOptions[1]?.value || dateOptions[0]?.value;
  const defaultTime = '09:00';
  const [fromCity, setFromCity] = useState('Ушарал');
  const [toCity, setToCity] = useState('Алматы');
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState(defaultTime);
  const [seats, setSeats] = useState('2');
  const [baggage, setBaggage] = useState('1 чемодан');
  // No suggested fare: a made-up number reads as the going rate.
  const [price, setPrice] = useState('');
  const [comment, setComment] = useState('');
  // Where the driver stops for the passenger; the cities alone never said.
  const [pickup, setPickup] = useState<AddressValue>(knownPassengerAddress);
  const [loading, setLoading] = useState(false);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [activeBooking, setActiveBooking] = useState<any>(null);
  const [picker, setPicker] = useState<'from' | 'to' | 'date' | 'time' | null>(null);
  const [modal, setModal] = useState<{ visible: boolean; title: string; message: string }>({
    visible: false,
    title: '',
    message: '',
  });

  const selectedDateLabel =
    dateOptions.find((option) => option.value === date)?.label || t("Выберите дату");

  const loadCurrentIntercity = useCallback(async () => {
    try {
      const [ordersRes, bookingsRes] = await Promise.all([
        apiClient.get('/intercity-orders/my').catch(() => ({ data: [] })),
        apiClient.get('/intercity-bookings/my').catch(() => ({ data: [] })),
      ]);
      const orders = Array.isArray(ordersRes.data) ? ordersRes.data : [];
      const bookings = Array.isArray(bookingsRes.data) ? bookingsRes.data : [];
      const currentOrder =
        orders.find((item: any) =>
          ['SEARCHING_DRIVER', 'CONFIRMED', 'DRIVER_EN_ROUTE', 'BOARDING', 'IN_PROGRESS'].includes(item.status),
        ) ?? null;
      setActiveOrder(currentOrder);
      setActiveBooking(
        bookings.find((item: any) => ['CONFIRMED', 'BOARDING', 'IN_PROGRESS'].includes(item.status)) ?? null,
      );

      const invites = Array.isArray(currentOrder?.invites) ? currentOrder.invites : [];
      for (const invite of invites) {
        if (invite?.status !== 'PENDING' || typeof invite?.id !== 'string') {
          continue;
        }
        const routeText = `${invite?.trip?.fromCity || '-'} -> ${invite?.trip?.toCity || '-'}`;
        void saveNotificationToInbox({
          id: `intercity-trip-invite:${invite.id}`,
          title: t("Приглашение в рейс"),
          body: t("{0} приглашает: {1}", [invite?.trip?.driver?.fullName || 'Водитель', routeText]),
          data: { type: 'INTERCITY_TRIP_INVITE', orderId: currentOrder.id, inviteId: invite.id },
          source: 'local',
        });
      }
    } catch {
      setActiveOrder(null);
      setActiveBooking(null);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCurrentIntercity().catch(() => null);
      return undefined;
    }, [loadCurrentIntercity]),
  );

  const validateRoute = () => {
    if (!fromCity || !toCity) {
      throw new Error(t("Выберите маршрут"));
    }
    if (fromCity === toCity) {
      throw new Error(t("Города отправления и прибытия должны отличаться"));
    }
  };

  const openOffers = () => {
    try {
      validateRoute();
      navigation.navigate('IntercityOffers', {
        fromCity,
        toCity,
        date,
        time,
        seats,
        baggage,
        maxPrice: price,
        comment,
        pickup,
      });
    } catch (error: any) {
      setModal({
        visible: true,
        title: t("Межгород"),
        message: error?.message || t("Проверьте форму"),
      });
    }
  };

  const createProposal = async () => {
    setLoading(true);
    try {
      validateRoute();
      if (!(Number(price) > 0)) {
        throw new Error(t("Напишите, сколько готовы заплатить за место"));
      }
      if (!pickup.address.trim()) {
        throw new Error(t("Напишите, откуда вас забрать: улицу и дом или ориентир"));
      }
      const departureAt = composeIntercityDepartureAt(date, time);
      const response = await apiClient.post('/intercity-orders', {
        fromCity,
        toCity,
        departureAt,
        seats: Math.max(Number(seats || 1), 1),
        baggage: baggage === 'Без багажа' ? undefined : baggage,
        comment: comment.trim() || undefined,
        pickupAddress: pickup.address.trim(),
        pickupLat: pickup.coords?.lat,
        pickupLng: pickup.coords?.lng,
        price: Math.max(Number(price || 0), 0),
      });
      navigation.navigate('IntercityOrderStatus', { orderId: response.data.id });
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || t("Не удалось создать заявку");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <ServiceScreen
      accentColor={colors.accent}
      title={t("Межгород")}
      subtitle=""
      backLabel={t("К такси")}
      onBack={() => navigation.goBack()}
      // Pinned: both actions used to sit under the whole form, a scroll away.
      footer={
        <View style={styles.actionsRow}>
          <TouchableOpacity style={[styles.ctaButton, styles.ctaGhost]} activeOpacity={0.9} onPress={openOffers}>
            <Text style={styles.ctaGhostText}>{t("Показать рейсы")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.ctaButton, styles.ctaPrimary, loading && styles.ctaPrimaryDisabled]}
            activeOpacity={0.9}
            onPress={() => {
              if (!loading) {
                createProposal().catch?.(() => null);
              }
            }}
          >
            <Text style={styles.ctaPrimaryText}>{loading ? t("Создаем...") : t("Оставить заявку")}</Text>
          </TouchableOpacity>
        </View>
      }
    >
      {/* What is already under way comes first, one tap from its status. */}
      {activeOrder ? (
        <TouchableOpacity
          style={styles.activeRow}
          activeOpacity={0.9}
          onPress={() => navigation.navigate('IntercityOrderStatus', { orderId: activeOrder.id })}
          accessibilityRole="button"
        >
          <Ionicons name="hourglass-outline" size={22} color={colors.accentText} />
          <View style={styles.routeText}>
            <Text style={styles.fieldLabel}>{t("Моя заявка")}</Text>
            <Text style={styles.fieldValueSmall} numberOfLines={1}>
              {`${activeOrder.fromCity} → ${activeOrder.toCity}`}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
        </TouchableOpacity>
      ) : null}

      {activeBooking ? (
        <TouchableOpacity
          style={styles.activeRow}
          activeOpacity={0.9}
          onPress={() => navigation.navigate('IntercityTripStatus', { bookingId: activeBooking.id })}
          accessibilityRole="button"
        >
          <Ionicons name="car-outline" size={22} color={colors.accentText} />
          <View style={styles.routeText}>
            <Text style={styles.fieldLabel}>{t("Моя поездка")}</Text>
            <Text style={styles.fieldValueSmall} numberOfLines={1}>
              {`${activeBooking.trip?.fromCity || '-'} → ${activeBooking.trip?.toCity || '-'}`}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
        </TouchableOpacity>
      ) : null}

      {/* One route block, like the pickup card on the map: two rows, one swap. */}
      <View style={styles.routeGroup}>
        <TouchableOpacity
          style={styles.routeRow}
          activeOpacity={0.9}
          onPress={() => setPicker('from')}
          accessibilityRole="button"
          accessibilityLabel={t("Откуда: {0}", [fromCity])}
        >
          <View style={styles.dotFrom} />
          <View style={styles.routeText}>
            <Text style={styles.fieldLabel}>{t("Откуда")}</Text>
            <Text style={styles.fieldValue}>{fromCity}</Text>
          </View>
        </TouchableOpacity>
        <View style={styles.routeDivider} />
        <TouchableOpacity
          style={styles.routeRow}
          activeOpacity={0.9}
          onPress={() => setPicker('to')}
          accessibilityRole="button"
          accessibilityLabel={t("Куда: {0}", [toCity])}
        >
          <View style={styles.dotTo} />
          <View style={styles.routeText}>
            <Text style={styles.fieldLabel}>{t("Куда")}</Text>
            <Text style={styles.fieldValue}>{toCity}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.swapButton}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={t("Поменять города местами")}
          onPress={() => {
            setFromCity(toCity);
            setToCity(fromCity);
          }}
        >
          <Ionicons name="swap-vertical" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      <AddressField
        label={t("Откуда забрать")}
        value={pickup}
        onChange={setPickup}
        onLocateDenied={() =>
          setModal({ visible: true, title: t("Геолокация не разрешена"), message: t("Напишите адрес или ориентир вручную.") })
        }
      />

      <View style={styles.row}>
        <TouchableOpacity style={[styles.selectField, styles.halfField]} activeOpacity={0.9} onPress={() => setPicker('date')}>
          <Ionicons name="calendar-outline" size={20} color={colors.sheetTextSecondary} />
          <View style={styles.routeText}>
            <Text style={styles.fieldLabel}>{t("Дата")}</Text>
            <Text style={styles.fieldValueSmall} numberOfLines={1}>{selectedDateLabel}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.selectField, styles.halfField]} activeOpacity={0.9} onPress={() => setPicker('time')}>
          <Ionicons name="time-outline" size={20} color={colors.sheetTextSecondary} />
          <View style={styles.routeText}>
            <Text style={styles.fieldLabel}>{t("Время")}</Text>
            <Text style={styles.fieldValueSmall}>{time}</Text>
          </View>
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionLabel}>{t("Сколько мест")}</Text>
      <View style={styles.choiceRow}>
        {seatOptions.map((option) => {
          const active = seats === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.choiceChip, styles.seatChip, active && styles.choiceChipActive]}
              activeOpacity={0.9}
              onPress={() => setSeats(option)}
              accessibilityRole="button"
              accessibilityLabel={t("Мест: {0}", [option])}
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.choiceText, styles.seatText, active && styles.choiceTextActive]}>{option}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>{t("Багаж")}</Text>
      <View style={styles.choiceRow}>
        {baggageOptions.map((option) => {
          const active = baggage === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.choiceChip, styles.baggageChip, active && styles.choiceChipActive]}
              activeOpacity={0.9}
              onPress={() => setBaggage(option)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{t(option)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>{t("Ваша цена за место")}</Text>
      <View style={styles.priceField}>
        <TextInput
          style={styles.priceInput}
          value={price}
          onChangeText={(text) => setPrice(text.replace(/\D/g, ''))}
          keyboardType="number-pad"
          placeholder={t("Например, 10000")}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={t("Ваша цена за место в тенге")}
        />
        <Text style={styles.priceUnit}>₸</Text>
      </View>
      <TextInput
        style={[styles.input, styles.commentInput]}
        value={comment}
        onChangeText={setComment}
        placeholder={t("Комментарий водителю")}
        placeholderTextColor={colors.textTertiary}
        multiline
      />

      <OptionPickerModal
        visible={picker === 'from'}
        title={t("Выберите город отправления")}
        options={INTERCITY_CITIES.map((city) => ({ value: city, label: city }))}
        selectedValue={fromCity}
        onSelect={setFromCity}
        onClose={() => setPicker(null)}
      />
      <OptionPickerModal
        visible={picker === 'to'}
        title={t("Выберите город прибытия")}
        options={INTERCITY_CITIES.map((city) => ({ value: city, label: city }))}
        selectedValue={toCity}
        onSelect={setToCity}
        onClose={() => setPicker(null)}
      />
      <OptionPickerModal
        visible={picker === 'date'}
        title={t("Выберите дату")}
        options={dateOptions}
        selectedValue={date}
        onSelect={setDate}
        onClose={() => setPicker(null)}
      />
      <OptionPickerModal
        visible={picker === 'time'}
        title={t("Выберите время")}
        options={INTERCITY_TIME_OPTIONS.map((option) => ({ value: option, label: option }))}
        selectedValue={time}
        onSelect={setTime}
        onClose={() => setPicker(null)}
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

const styles = themed(() => StyleSheet.create({
  routeGroup: {
    backgroundColor: colors.sheetCard,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    marginBottom: 12,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 68,
    paddingHorizontal: 18,
    paddingRight: 72,
  },
  routeText: {
    flex: 1,
  },
  routeDivider: {
    height: 1,
    backgroundColor: colors.sheetBorder,
    marginLeft: 40,
    marginRight: 72,
  },
  dotFrom: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.info },
  dotTo: { width: 8, height: 8, backgroundColor: colors.danger },
  swapButton: {
    position: 'absolute',
    right: 14,
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sheetRaised,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 14,
  },
  halfField: {
    flex: 1,
  },
  fieldLabel: {
    color: colors.sheetTextSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
  },
  fieldValue: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
  },
  fieldValueSmall: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  sectionLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 10,
  },
  choiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  choiceChip: {
    minHeight: 48,
    backgroundColor: colors.sheetCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  seatChip: {
    flex: 1,
  },
  baggageChip: {
    flexBasis: '47%',
    flexGrow: 1,
  },
  // Filled, not outlined: the choice has to be readable at a glance.
  choiceChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  choiceText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '700',
  },
  seatText: {
    fontSize: 17,
  },
  choiceTextActive: {
    color: colors.onAccent,
    fontWeight: '800',
  },
  priceField: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  priceInput: {
    flex: 1,
    minHeight: 60,
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
  },
  priceUnit: {
    color: colors.sheetTextSecondary,
    fontSize: 22,
    fontWeight: '800',
  },
  input: {
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    paddingVertical: 15,
    color: colors.text,
    fontSize: 16,
    marginBottom: 12,
  },
  commentInput: {
    minHeight: 84,
    textAlignVertical: 'top',
    marginBottom: 0,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  ctaButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaGhost: {
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  ctaGhostText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  ctaPrimary: {
    backgroundColor: colors.accent,
  },
  ctaPrimaryDisabled: {
    opacity: 0.72,
  },
  ctaPrimaryText: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: '900',
  },
  activeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 62,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.sheetCard,
  },
}));
