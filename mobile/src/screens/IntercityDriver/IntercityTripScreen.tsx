import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import { Linking, StyleSheet, View } from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import type { Socket } from 'socket.io-client';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { createIntercitySocket } from '../../api/intercitySocket';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { OptionPickerModal } from '../../components/OptionPickerModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import {
  Avatar,
  PickupLine,
  RoundIcon,
  RouteLine,
  SeatIcons,
  StepProgress,
  type ProgressStep,
} from '../../components/Sheet/SheetParts';
import {
  buildIntercityDateOptions,
  composeIntercityDepartureAt,
  formatCancelRecord,
  INTERCITY_CITIES,
  INTERCITY_TIME_OPTIONS,
  splitIntercityDeparture,
} from '../../constants/intercity';
import { useThreadUnread } from '../../hooks/useThreadUnread';
import { loadAuth } from '../../storage/authStorage';
import { colors, themed, themedList } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { plural } from '../../utils/plural';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'IntercityTrip'>;

const nextStatusMap: Record<string, { status: string; label: string } | null> = themed(() => ({
  PLANNED: { status: 'BOARDING', label: t("Начать посадку") },
  BOARDING: { status: 'IN_PROGRESS', label: t("Выехать") },
  IN_PROGRESS: { status: 'COMPLETED', label: t("Завершить рейс") },
  COMPLETED: null,
  CANCELED: null,
}));

/** Until the car leaves, seats can change and passengers can be taken out. */
const EDITABLE_TRIP_STATUSES = ['PLANNED', 'BOARDING'];
const REMOVABLE_BOOKING_STATUSES = ['CONFIRMED', 'BOARDING'];


export const IntercityTripScreen: React.FC<Props> = ({ navigation, route }) => {
  const dateOptions = useMemo(() => buildIntercityDateOptions(10), []);
  const defaultDate = dateOptions[1]?.value || dateOptions[0]?.value;
  const [trip, setTrip] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fromCity, setFromCity] = useState('Ушарал');
  const [toCity, setToCity] = useState('Алматы');
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState('09:00');
  const [pricePerSeat, setPricePerSeat] = useState('');
  const [seatCapacity, setSeatCapacity] = useState('4');
  const [comment, setComment] = useState('');
  const [womenOnly, setWomenOnly] = useState(false);
  const [baggageSpace, setBaggageSpace] = useState(true);
  const [allowAnimals, setAllowAnimals] = useState(true);
  const [departWhenFull, setDepartWhenFull] = useState(false);
  const [picker, setPicker] = useState<'from' | 'to' | 'date' | 'time' | null>(null);
  const [modal, setModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    primaryMode?: 'cancel-trip' | 'remove-booking';
    bookingId?: string;
  }>({
    visible: false,
    title: '',
    message: '',
  });
  const [savingSeats, setSavingSeats] = useState(false);
  const { intercityUnreadByThread, refresh: refreshThreadUnread } = useThreadUnread({ autoRefresh: false });

  const isCreateMode = !route.params?.tripId;

  const loadTrip = useCallback(async () => {
    if (!route.params?.tripId) {
      setTrip(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await apiClient.get(`/intercity-trips/${route.params.tripId}`);
      setTrip(response.data);
    } finally {
      setLoading(false);
    }
  }, [route.params?.tripId]);

  useEffect(() => {
    loadTrip().catch(() => null);
  }, [loadTrip]);

  useFocusEffect(
    useCallback(() => {
      if (!route.params?.tripId) {
        return () => undefined;
      }
      refreshThreadUnread().catch(() => null);
      loadTrip().catch(() => null);
      return () => undefined;
    }, [loadTrip, refreshThreadUnread, route.params?.tripId]),
  );

  useEffect(() => {
    if (!route.params?.tripId) {
      return undefined;
    }

    let mounted = true;
    let socket: Socket | null = null;

    const setupSocket = async () => {
      const auth = await loadAuth();
      if (!auth?.accessToken || !mounted) {
        return;
      }
      socket = createIntercitySocket(auth.accessToken);
      socket.on('connect', () => {
        socket?.emit('join:intercity-trip', { tripId: route.params?.tripId });
      });
      socket.on('intercity-trip:updated', (nextTrip: any) => {
        if (!mounted || nextTrip?.id !== route.params?.tripId) {
          return;
        }
        setTrip(nextTrip);
        setLoading(false);
      });
      socket.on('intercity-booking:updated', () => {
        if (!mounted) {
          return;
        }
        loadTrip().catch(() => null);
      });
    };

    setupSocket().catch(() => null);
    return () => {
      mounted = false;
      socket?.disconnect();
    };
  }, [loadTrip, route.params?.tripId]);

  const showError = (error: any, fallback: string) => {
    const message = error?.response?.data?.message || fallback;
    setModal({
      visible: true,
      title: t("Межгород"),
      message: Array.isArray(message) ? message.join(', ') : message,
    });
  };

  const createTrip = async () => {
    if (!(Number(pricePerSeat) > 0)) {
      setModal({ visible: true, title: t("Межгород"), message: t("Укажите цену за место") });
      return;
    }
    setSaving(true);
    try {
      const departureAt = composeIntercityDepartureAt(date, time);
      const response = await apiClient.post('/intercity-trips', {
        fromCity,
        toCity,
        departureAt,
        pricePerSeat: Number(pricePerSeat),
        seatCapacity: Number(seatCapacity),
        comment: comment.trim() || undefined,
        womenOnly,
        baggageSpace,
        allowAnimals,
        departWhenFull,
      });
      // The form is done with: Back from the new trip goes to the list, not here.
      navigation.replace('IntercityTrip', { tripId: response.data.id });
    } catch (error: any) {
      showError(error, t("Не удалось создать рейс"));
    } finally {
      setSaving(false);
    }
  };

  const advanceStatus = async () => {
    const next = nextStatusMap[trip?.status];
    if (!next) {
      return;
    }
    try {
      await apiClient.patch(`/intercity-trips/${trip.id}/status`, { status: next.status });
      await loadTrip();
    } catch (error: any) {
      showError(error, t("Не удалось обновить статус рейса"));
    }
  };

  const confirmCancel = () => {
    setModal({
      visible: true,
      title: t("Отменить рейс?"),
      message: t("Рейс будет снят, а пассажиры увидят отмену."),
      primaryMode: 'cancel-trip',
    });
  };

  const cancelTrip = async () => {
    try {
      await apiClient.patch(`/intercity-trips/${trip.id}/status`, { status: 'CANCELED' });
      setModal({ visible: false, title: '', message: '' });
      navigation.goBack();
    } catch (error: any) {
      showError(error, t("Не удалось отменить рейс"));
    }
  };

  const confirmRemoveBooking = (booking: any) => {
    const name = booking.passenger?.fullName || booking.passenger?.user?.phone || t("Пассажир");
    setModal({
      visible: true,
      title: t("Убрать пассажира?"),
      message: t("{0} получит уведомление, что бронь снята, а места снова станут свободными.", [name]),
      primaryMode: 'remove-booking',
      bookingId: booking.id,
    });
  };

  const removeBooking = async (bookingId: string) => {
    try {
      const response = await apiClient.post(`/intercity-trips/${trip.id}/bookings/${bookingId}/remove`);
      setTrip(response.data);
      setModal({ visible: false, title: '', message: '' });
    } catch (error: any) {
      showError(error, t("Не удалось убрать пассажира"));
    }
  };

  const activeBookings = useMemo(
    () =>
      Array.isArray(trip?.bookings)
        ? trip.bookings.filter((booking: any) => booking.status !== 'CANCELED')
        : [],
    [trip?.bookings],
  );
  const bookedSeats = activeBookings.reduce(
    (sum: number, booking: any) => sum + Number(booking.seatsBooked || 0),
    0,
  );
  const seatCapacityTotal = Number(trip?.seatCapacity || 0);
  const offlineSeats = Number(trip?.offlineSeats || 0);
  const maxOfflineSeats = Math.max(seatCapacityTotal - bookedSeats, 0);
  const freeSeatsLeft = Math.max(seatCapacityTotal - bookedSeats - offlineSeats, 0);
  const canEditTrip = EDITABLE_TRIP_STATUSES.includes(trip?.status);

  const saveOfflineSeats = async (next: number) => {
    if (savingSeats || next < 0 || next > maxOfflineSeats || next === offlineSeats) {
      return;
    }
    setSavingSeats(true);
    try {
      const response = await apiClient.patch(`/intercity-trips/${trip.id}/offline-seats`, {
        offlineSeats: next,
      });
      setTrip(response.data);
    } catch (error: any) {
      showError(error, t("Не удалось обновить места"));
    } finally {
      setSavingSeats(false);
    }
  };

  const unread = intercityUnreadByThread[`TRIP:${trip?.id}`] ?? 0;
  const dateLabel = dateOptions.find((option) => option.value === date)?.label || date;
  const seatsNumber = Math.min(Math.max(Number(seatCapacity) || 4, 1), 8);

  if (isCreateMode) {
    const toggles: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; on: boolean; flip: () => void }[] = [
      { key: 'bag', icon: 'briefcase-outline', label: t("Багаж"), on: baggageSpace, flip: () => setBaggageSpace((v) => !v) },
      { key: 'paw', icon: 'paw-outline', label: t("Животные"), on: allowAnimals, flip: () => setAllowAnimals((v) => !v) },
      { key: 'women', icon: 'woman-outline', label: t("Женский"), on: womenOnly, flip: () => setWomenOnly((v) => !v) },
    ];
    return (
      <FadeInScreen>
        <ServiceScreen
          asSheet
          accentColor={colors.accent}
          title={t("Новый рейс")}
          footer={
            <TouchableOpacity
              style={[styles.accentButton, saving && styles.dimmed]}
              disabled={saving}
              onPress={() => {
                createTrip().catch(() => null);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.accentButtonText}>{saving ? t("Создаём…") : t("Создать рейс")}</Text>
            </TouchableOpacity>
          }
        >
          <View style={[styles.card, styles.routeCard]}>
            <TouchableOpacity style={styles.routeRow} onPress={() => setPicker('from')} accessibilityRole="button">
              <View style={styles.routeDot} />
              <View>
                <Text style={styles.fieldLabel}>{t("Откуда")}</Text>
                <Text style={styles.routeCity}>{fromCity}</Text>
              </View>
            </TouchableOpacity>
            <View style={styles.routeDivider} />
            <TouchableOpacity style={styles.routeRow} onPress={() => setPicker('to')} accessibilityRole="button">
              <View style={styles.routeSquare} />
              <View>
                <Text style={styles.fieldLabel}>{t("Куда")}</Text>
                <Text style={styles.routeCity}>{toCity}</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.swapButton}
              onPress={() => {
                setFromCity(toCity);
                setToCity(fromCity);
              }}
              accessibilityRole="button"
              accessibilityLabel={t("Поменять города местами")}
            >
              <Ionicons name="swap-vertical" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.row}>
            <TouchableOpacity style={[styles.card, styles.half, styles.pickField]} onPress={() => setPicker('date')} accessibilityRole="button">
              <Ionicons name="calendar-outline" size={20} color={colors.sheetTextSecondary} />
              <View style={styles.flex}>
                <Text style={styles.fieldLabel}>{t("Дата")}</Text>
                <Text style={styles.fieldValue} numberOfLines={1}>{dateLabel}</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.card, styles.half, styles.pickField]} onPress={() => setPicker('time')} accessibilityRole="button">
              <Ionicons name="time-outline" size={20} color={colors.sheetTextSecondary} />
              <View style={styles.flex}>
                <Text style={styles.fieldLabel}>{departWhenFull ? t("Не раньше") : t("Время")}</Text>
                <Text style={styles.fieldValue}>{time}</Text>
              </View>
            </TouchableOpacity>
          </View>

          <View style={styles.row}>
            <View style={[styles.card, styles.half, styles.priceField]}>
              <Text style={styles.fieldLabel}>{t("Цена за место, ₸")}</Text>
              <TextInput
                style={styles.priceInput}
                value={pricePerSeat}
                onChangeText={(value) => setPricePerSeat(value.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                placeholder="9000"
                placeholderTextColor={colors.textTertiary}
                accessibilityLabel={t("Цена за место")}
              />
            </View>
            <View style={[styles.card, styles.half, styles.stepperField]}>
              <Text style={styles.stepperLabel}>{t("Мест")}</Text>
              <View style={styles.stepper}>
                <TouchableOpacity
                  style={styles.squareBtn}
                  disabled={seatsNumber <= 1}
                  onPress={() => setSeatCapacity(String(seatsNumber - 1))}
                  accessibilityRole="button"
                  accessibilityLabel={t("Меньше мест")}
                >
                  <Ionicons name="remove" size={18} color={colors.text} />
                </TouchableOpacity>
                <Text style={styles.stepperValue}>{seatsNumber}</Text>
                <TouchableOpacity
                  style={styles.squareBtn}
                  disabled={seatsNumber >= 8}
                  onPress={() => setSeatCapacity(String(seatsNumber + 1))}
                  accessibilityRole="button"
                  accessibilityLabel={t("Больше мест")}
                >
                  <Ionicons name="add" size={18} color={colors.text} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <Text style={styles.section}>{t("Выезд")}</Text>
          <View style={styles.row}>
            {[
              [false, 'Ко времени'],
              [true, 'Как заполнится'],
            ].map(([value, label]) => (
              <TouchableOpacity
                key={String(label)}
                style={[styles.chip, styles.half, departWhenFull === value && styles.chipOn]}
                onPress={() => setDepartWhenFull(Boolean(value))}
                accessibilityRole="radio"
                accessibilityState={{ selected: departWhenFull === value }}
              >
                <Text style={[styles.chipText, departWhenFull === value && styles.chipTextOn]}>{label as string}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={[styles.card, styles.commentInput]}
            value={comment}
            onChangeText={setComment}
            placeholder={t("Комментарий: где ждёте, остановки")}
            placeholderTextColor={colors.textTertiary}
            multiline
          />

          <Text style={styles.section}>{t("В салоне")}</Text>
          <View style={styles.row}>
            {toggles.map((item) => (
              <TouchableOpacity
                key={item.key}
                style={[styles.tile, item.on && styles.chipOn]}
                onPress={item.flip}
                accessibilityRole="switch"
                accessibilityState={{ checked: item.on }}
                accessibilityLabel={item.label}
              >
                <Ionicons name={item.icon} size={20} color={item.on ? colors.onAccent : colors.sheetTextSecondary} />
                <Text style={[styles.chipText, item.on && styles.chipTextOn]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <OptionPickerModal
            visible={picker === 'from'}
            title={t("Город отправления")}
            options={INTERCITY_CITIES.map((city) => ({ value: city, label: city }))}
            selectedValue={fromCity}
            onSelect={setFromCity}
            onClose={() => setPicker(null)}
          />
          <OptionPickerModal
            visible={picker === 'to'}
            title={t("Город прибытия")}
            options={INTERCITY_CITIES.map((city) => ({ value: city, label: city }))}
            selectedValue={toCity}
            onSelect={setToCity}
            onClose={() => setPicker(null)}
          />
          <OptionPickerModal
            visible={picker === 'date'}
            title={t("Дата рейса")}
            options={dateOptions}
            selectedValue={date}
            onSelect={setDate}
            onClose={() => setPicker(null)}
          />
          <OptionPickerModal
            visible={picker === 'time'}
            title={t("Время рейса")}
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
      </FadeInScreen>
    );
  }

  const when = splitIntercityDeparture(trip?.departureAt);
  const status = STATUS_LOOK[trip?.status] ?? { label: t("Рейс"), color: colors.sheetTextSecondary };
  const next = nextStatusMap[trip?.status];
  const canCancel = trip?.status && trip.status !== 'COMPLETED' && trip.status !== 'CANCELED';
  const stage = Math.max(STAGES.indexOf(trip?.status), 0);

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      loading={loading}
      accentColor={colors.accent}
      title={t("Мой рейс")}
      footer={
        canCancel || next ? (
          <View style={styles.footerRow}>
            {canCancel ? (
              <TouchableOpacity style={styles.cancelButton} onPress={confirmCancel} accessibilityRole="button">
                <Text style={styles.cancelText}>{t("Отменить рейс")}</Text>
              </TouchableOpacity>
            ) : null}
            {next ? (
              <TouchableOpacity
                style={[styles.accentButton, styles.flex]}
                onPress={() => {
                  advanceStatus().catch(() => null);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.accentButtonText}>{next.label}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : undefined
      }
    >
      <View style={styles.card}>
        <Text style={styles.statusLine}>
          <Text style={{ color: status.color }}>● {status.label}</Text>
          <Text style={styles.statusNote}>{t("· {0} ₸ за место", [Math.round(Number(trip?.pricePerSeat || 0))])}</Text>
        </Text>
        <RouteLine
          from={trip?.fromCity || '—'}
          to={trip?.toCity || '—'}
          fromNote={trip?.departWhenFull ? t("как заполнится, с {0}", [when.time]) : `${when.time}, ${when.day}`}
        />
        {trip?.status === 'CANCELED' ? (
          <Text style={styles.canceled}>{t("Рейс отменён.")}</Text>
        ) : (
          <View style={styles.progress}>
            <StepProgress steps={TRIP_STEPS} current={stage} />
          </View>
        )}
        <View style={styles.factsRow}>
          {[
            trip?.womenOnly ? 'Женский салон' : 'Салон общий',
            trip?.baggageSpace ? 'Багаж можно' : 'Без багажа',
            trip?.allowAnimals ? 'Животные можно' : 'Без животных',
          ].map((fact) => (
            <View key={fact} style={styles.factChip}>
              <Text style={styles.factChipText}>{fact}</Text>
            </View>
          ))}
        </View>
        {trip?.comment ? <Text style={styles.tripComment}>{trip.comment}</Text> : null}
      </View>

      {canEditTrip ? (
        <View style={styles.card}>
          <View style={styles.seatsHead}>
            <View style={styles.flex}>
              <Text style={styles.seatsTitle}>{t("Свободно {0} из {1}", [freeSeatsLeft, seatCapacityTotal])}</Text>
              <View style={styles.seatIcons}>
                <SeatIcons free={freeSeatsLeft} total={seatCapacityTotal} />
              </View>
            </View>
            <TouchableOpacity
              style={[styles.squareBtn, (offlineSeats <= 0 || savingSeats) && styles.dimmed]}
              onPress={() => saveOfflineSeats(offlineSeats - 1)}
              disabled={offlineSeats <= 0 || savingSeats}
              accessibilityRole="button"
              accessibilityLabel={t("Освободить одно место")}
            >
              <Ionicons name="remove" size={20} color={colors.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.squareBtn, (offlineSeats >= maxOfflineSeats || savingSeats) && styles.dimmed]}
              onPress={() => saveOfflineSeats(offlineSeats + 1)}
              disabled={offlineSeats >= maxOfflineSeats || savingSeats}
              accessibilityRole="button"
              accessibilityLabel={t("Занять одно место")}
            >
              <Ionicons name="add" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
          <Text style={styles.seatsHint}>
            {offlineSeats > 0 ? t("Занято вне приложения: {0}. ", [offlineSeats]) : ''}{t("Взяли кого-то на вокзале? Отметьте плюсом.")}</Text>
          {freeSeatsLeft > 0 ? (
            <TouchableOpacity style={styles.fullButton} onPress={() => saveOfflineSeats(maxOfflineSeats)} accessibilityRole="button">
              <Text style={styles.fullButtonText}>{t("Машина заполнена")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <View style={styles.passengersHead}>
        <Text style={styles.section}>{t("Пассажиры")}</Text>
        <TouchableOpacity
          style={styles.chatChip}
          onPress={() =>
            navigation.navigate('IntercityChat', {
              threadType: 'TRIP',
              threadId: trip.id,
              title: t("Рейс {0} → {1}", [trip.fromCity, trip.toCity]),
            })
          }
          accessibilityRole="button"
          accessibilityLabel={unread > 0 ? t("Чат рейса, новых: {0}", [unread]) : t("Чат рейса")}
        >
          <Ionicons name="chatbubble-outline" size={18} color={colors.text} />
          <Text style={styles.chatChipText}>{t("Чат рейса")}</Text>
          {unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{Math.min(unread, 99)}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      <View style={[styles.card, styles.listCard]}>
        {activeBookings.length ? (
          activeBookings.map((booking: any, index: number) => {
            const name = booking.passenger?.fullName || booking.passenger?.user?.phone || t("Пассажир");
            const phone = booking.passenger?.user?.phone;
            const seatsText = t("{0} {1} · {2} ₸", [booking.seatsBooked, plural(Number(booking.seatsBooked), ['место', 'места', 'мест']), Math.round(Number(booking.totalPrice || 0))]);
            return (
              <View key={booking.id} style={[styles.paxRow, index > 0 && styles.paxDivider]}>
                <View style={styles.paxHead}>
                  <Avatar name={booking.passenger?.fullName} size={40} />
                  <View style={styles.flex}>
                    <Text style={styles.paxName} numberOfLines={1}>{name}</Text>
                    <Text style={styles.paxSub}>{seatsText}</Text>
                    {formatCancelRecord(booking.passengerCancelCount) ? (
                      <Text style={styles.cancelRecord}>{formatCancelRecord(booking.passengerCancelCount)}</Text>
                    ) : null}
                  </View>
                  {phone ? (
                    <TouchableOpacity
                      onPress={() => Linking.openURL(`tel:${phone}`).catch(() => null)}
                      accessibilityRole="button"
                      accessibilityLabel={t("Позвонить: {0}", [name])}
                    >
                      <RoundIcon name="call-outline" />
                    </TouchableOpacity>
                  ) : null}
                  {canEditTrip && REMOVABLE_BOOKING_STATUSES.includes(booking.status) ? (
                    <TouchableOpacity
                      onPress={() => confirmRemoveBooking(booking)}
                      accessibilityRole="button"
                      accessibilityLabel={t("Убрать пассажира {0}", [name])}
                    >
                      <View style={styles.removeRound}>
                        <Ionicons name="close" size={20} color={colors.dangerTextStrong} />
                      </View>
                    </TouchableOpacity>
                  ) : null}
                </View>
                <PickupLine
                  address={booking.pickupAddress}
                  lat={booking.pickupLat}
                  lng={booking.pickupLng}
                  city={trip?.fromCity}
                  withRoute
                />
                {booking.comment ? <Text style={styles.paxComment}>{booking.comment}</Text> : null}
              </View>
            );
          })
        ) : (
          <Text style={styles.emptyText}>{t("Пока никто не забронировал этот рейс.")}</Text>
        )}
      </View>

      <DarkAlertModal
        visible={modal.visible}
        title={modal.title}
        message={modal.message}
        primaryLabel={
          modal.primaryMode === 'cancel-trip'
            ? t("Отменить рейс")
            : modal.primaryMode === 'remove-booking'
              ? t("Убрать")
              : t("Понятно")
        }
        secondaryLabel={modal.primaryMode ? t("Не сейчас") : undefined}
        primaryVariant={modal.primaryMode ? 'danger' : 'default'}
        onPrimary={() => {
          if (modal.primaryMode === 'cancel-trip') {
            cancelTrip().catch(() => null);
            return;
          }
          if (modal.primaryMode === 'remove-booking' && modal.bookingId) {
            removeBooking(modal.bookingId).catch(() => null);
            return;
          }
          setModal({ visible: false, title: '', message: '' });
        }}
        onSecondary={
          modal.primaryMode
            ? () => setModal({ visible: false, title: '', message: '' })
            : undefined
        }
      />
    </ServiceScreen>
    </FadeInScreen>
  );
};

const STAGES = ['PLANNED', 'BOARDING', 'IN_PROGRESS', 'COMPLETED'];
const TRIP_STEPS: ProgressStep[] = themedList(() => ([
  { icon: 'calendar-outline', label: t("План") },
  { icon: 'people-outline', label: t("Посадка") },
  { icon: 'car-outline', label: t("В пути") },
  { icon: 'flag-outline', label: t("Готово") },
]));
const STATUS_LOOK: Record<string, { label: string; color: string }> = themed(() => ({
  PLANNED: { label: t("Запланирован"), color: colors.accent },
  BOARDING: { label: t("Посадка"), color: colors.warning },
  IN_PROGRESS: { label: t("В пути"), color: colors.success },
  COMPLETED: { label: t("Завершён"), color: colors.sheetTextSecondary },
  CANCELED: { label: t("Отменён"), color: colors.dangerText },
}));

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.45 },
  row: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  half: { flex: 1, marginBottom: 0 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  routeCard: { paddingVertical: 4, paddingRight: 72 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  routeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.info },
  routeSquare: { width: 8, height: 8, backgroundColor: colors.danger },
  routeDivider: { height: 1, backgroundColor: colors.sheetBorder, marginLeft: 22 },
  routeCity: { color: colors.text, fontSize: 19, fontWeight: '800' },
  swapButton: {
    position: 'absolute',
    right: 14,
    top: 44,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickField: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderRadius: 20 },
  fieldLabel: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  fieldValue: { color: colors.text, fontSize: 16, fontWeight: '700' },
  priceField: { paddingVertical: 10, borderRadius: 20 },
  priceInput: { color: colors.text, fontSize: 19, fontWeight: '800', padding: 0, marginTop: 2 },
  stepperField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: 20,
  },
  stepperLabel: { color: colors.text, fontSize: 15, fontWeight: '700' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepperValue: { color: colors.text, fontSize: 18, fontWeight: '900', minWidth: 14, textAlign: 'center' },
  squareBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 10, marginTop: 4 },
  chip: {
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  chipTextOn: { color: colors.onAccent, fontWeight: '800' },
  tile: {
    flex: 1,
    minHeight: 72,
    gap: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentInput: { color: colors.text, fontSize: 15, minHeight: 56, borderRadius: 18, paddingVertical: 14 },
  accentButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  accentButtonText: { color: colors.onAccent, fontSize: 16, fontWeight: '900' },
  footerRow: { flexDirection: 'row', gap: 10 },
  cancelButton: {
    minHeight: 56,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  cancelText: { color: colors.dangerText, fontSize: 15, fontWeight: '800' },
  statusLine: { fontSize: 14, fontWeight: '800', marginBottom: 12 },
  statusNote: { color: colors.sheetTextSecondary, fontWeight: '600' },
  canceled: { color: colors.dangerText, fontSize: 15, fontWeight: '600', marginTop: 14 },
  progress: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  factsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  factChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.sheetRaised },
  factChipText: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  tripComment: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: 10 },
  seatsHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  seatsTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  seatIcons: { marginTop: 6 },
  seatsHint: { color: colors.sheetTextSecondary, fontSize: 13, lineHeight: 18, marginTop: 10 },
  fullButton: {
    minHeight: 46,
    marginTop: 12,
    borderRadius: 16,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullButtonText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  passengersHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  chatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  chatChipText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  listCard: { paddingVertical: 4 },
  paxRow: { paddingVertical: 12 },
  paxDivider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  paxHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  paxName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  paxSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 1 },
  paxComment: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: 8 },
  cancelRecord: { color: colors.warningText, fontSize: 13, fontWeight: '600', marginTop: 2 },
  removeRound: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sheetRaised,
  },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15, paddingVertical: 14 },
}));
