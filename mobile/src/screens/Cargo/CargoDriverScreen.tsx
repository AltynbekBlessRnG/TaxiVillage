import React, { useCallback, useRef, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import { Linking, Modal, Pressable, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { Avatar, RoundIcon, openRoute } from '../../components/Sheet/SheetParts';
import { FadeInScreen } from '../../components/FadeInScreen';
import { showAlert } from '../../components/AppAlert';
import { apiErrorText, cargoApi, tenge, type CargoOrder } from '../../api/cargo';
import { colors } from '../../theme/colors';
import { cargoStyles as s } from './cargoStyles';
import { CargoSummary } from './CargoParts';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'CargoDriver'>;

const POLL_MS = 8000;
const STEPS_UP = [500, 1000, 2000];

export const CargoDriverScreen: React.FC<Props> = ({ navigation }) => {
  const [board, setBoard] = useState<CargoOrder[]>([]);
  const [active, setActive] = useState<CargoOrder | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offering, setOffering] = useState<CargoOrder | null>(null);
  const [price, setPrice] = useState('');
  const [comment, setComment] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextActive, nextBoard] = await Promise.all([cargoApi.active(), cargoApi.board()]);
      setActive(nextActive);
      setBoard(nextBoard);
      setBlocked(null);
    } catch (error: any) {
      if (error?.response?.status === 403) {
        setBlocked(apiErrorText(error, t("Включите грузовые заказы в профиле")));
      }
    } finally {
      setLoaded(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      timer.current = setInterval(load, POLL_MS);
      return () => {
        if (timer.current) clearInterval(timer.current);
      };
    }, [load]),
  );

  const openOffer = (order: CargoOrder) => {
    setOffering(order);
    setPrice(String(Math.round(Number(order.myOffer?.price ?? order.price))));
    setComment(order.myOffer?.comment ?? '');
  };

  const sendOffer = async () => {
    if (!offering || busy) return;
    if (!(Number(price) >= 100)) {
      showAlert(t("Цена"), t("Напишите свою цену в тенге."));
      return;
    }
    setBusy(true);
    try {
      await cargoApi.offer(offering.id, Number(price), comment.trim() || undefined);
      setOffering(null);
      await load();
    } catch (error) {
      showAlert(t("Не получилось"), apiErrorText(error, t("Не удалось отправить цену")));
      load();
    } finally {
      setBusy(false);
    }
  };

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (error) {
      showAlert(t("Не получилось"), apiErrorText(error, fallback));
      load();
    } finally {
      setBusy(false);
    }
  };

  const withdraw = (order: CargoOrder) =>
    run(() => cargoApi.withdraw(order.id), t("Не удалось отозвать цену"));

  const backOut = (order: CargoOrder) =>
    showAlert(t("Отказаться от заказа?"), t("Заказ вернётся клиенту, он выберет другого водителя."), [
      { text: t("Нет"), style: 'cancel' },
      {
        text: t("Отказаться"),
        style: 'destructive',
        onPress: () => run(() => cargoApi.driverCancel(order.id), t("Не удалось отказаться")),
      },
    ]);

  if (!loaded) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.accent} title={t("Грузовые заказы")} />
      </FadeInScreen>
    );
  }

  return (
    <FadeInScreen>
      <ServiceScreen asSheet accentColor={colors.accent} title={t("Грузовые заказы")}>
        {blocked ? (
          <View style={[s.card, s.empty]}>
            <MaterialCommunityIcons name="truck-outline" size={34} color={colors.sheetTextSecondary} />
            <Text style={s.emptyTitle}>{blocked}</Text>
            <Text style={[s.hint, { textAlign: 'center' }]}>
              {t("В профиле включите «Грузовые» и выберите, какая у вас машина. Тогда здесь появятся заказы.")}</Text>
            <TouchableOpacity
              style={[s.primary, { alignSelf: 'stretch', marginTop: 6 }]}
              onPress={() => navigation.navigate('DriverProfile')}
              accessibilityRole="button"
            >
              <Text style={s.primaryText}>{t("Открыть профиль")}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {active ? (
          <>
            <Text style={s.sectionLabel}>
              {active.status === 'ASSIGNED' ? t("Клиент выбрал вас") : t("Везёте сейчас")}
            </Text>
            <View style={[s.card, { borderColor: colors.accentBorder }]}>
              <CargoSummary order={active} price={active.finalPrice} priceLabel={t("Договорились")} />
              <View style={[s.row, { marginTop: 14 }]}>
                <Avatar name={active.passenger?.fullName} />
                <View style={s.flex}>
                  <Text style={s.personName} numberOfLines={1}>
                    {active.passenger?.fullName || t("Клиент")}
                  </Text>
                  <Text style={s.personSub}>{active.passenger?.user.phone}</Text>
                </View>
                <TouchableOpacity
                  onPress={() =>
                    openRoute(
                      active.status === 'ASSIGNED'
                        ? { lat: active.pickupLat, lng: active.pickupLng, address: active.pickupAddress, city: 'Ушарал' }
                        : { lat: active.dropoffLat, lng: active.dropoffLng, address: active.dropoffAddress, city: 'Ушарал' },
                    )
                  }
                  accessibilityRole="button"
                  accessibilityLabel={active.status === 'ASSIGNED' ? t("Маршрут к клиенту") : t("Маршрут к месту доставки")}
                >
                  <RoundIcon name="navigate-outline" />
                </TouchableOpacity>
                {active.passenger?.user.phone ? (
                  <TouchableOpacity
                    onPress={() => Linking.openURL(`tel:${active.passenger?.user.phone}`).catch(() => null)}
                    accessibilityRole="button"
                    accessibilityLabel={t("Позвонить клиенту {0}", [active.passenger.user.phone])}
                  >
                    <RoundIcon name="call-outline" accent />
                  </TouchableOpacity>
                ) : null}
              </View>
              <TouchableOpacity
                style={[s.primary, { marginTop: 14 }, busy && s.disabled]}
                disabled={busy}
                onPress={() =>
                  active.status === 'ASSIGNED'
                    ? run(() => cargoApi.start(active.id), t("Не удалось начать"))
                    : run(() => cargoApi.complete(active.id), t("Не удалось завершить"))
                }
                accessibilityRole="button"
              >
                <Text style={s.primaryText}>
                  {active.status === 'ASSIGNED' ? t("Груз погружен, едем") : t("Груз доставлен")}
                </Text>
              </TouchableOpacity>
              {active.status === 'ASSIGNED' ? (
                <TouchableOpacity
                  style={[s.ghost, { marginTop: 10, minHeight: 48 }]}
                  disabled={busy}
                  onPress={() => backOut(active)}
                  accessibilityRole="button"
                >
                  <Text style={s.dangerText}>{t("Отказаться")}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        ) : null}

        {!blocked ? (
          <>
            <Text style={s.sectionLabel}>{t("Новые заказы")}</Text>
            {active ? (
              <Text style={[s.hint, { marginBottom: 12 }]}>
                {t("Предлагать цену на новые заказы можно после того, как завершите текущий.")}</Text>
            ) : null}
            {board.length === 0 ? (
              <View style={[s.card, s.empty]}>
                <Ionicons name="cube-outline" size={30} color={colors.sheetTextSecondary} />
                <Text style={s.emptyTitle}>{t("Пока заказов нет")}</Text>
                <Text style={[s.hint, { textAlign: 'center' }]}>
                  {t("Когда клиент закажет перевозку, придёт уведомление.")}</Text>
              </View>
            ) : (
              board.map((order) => (
                <View key={order.id} style={s.card}>
                  <CargoSummary order={order} />
                  <View style={[s.row, { marginTop: 10, gap: 14 }]}>
                    {order.distanceKm != null ? (
                      <Text style={s.priceSmall}>{t("{0} км от вас", [order.distanceKm])}</Text>
                    ) : null}
                    {(order.otherOffers ?? 0) > 0 ? (
                      <Text style={s.priceSmall}>{t("Других предложений: {0}", [order.otherOffers])}</Text>
                    ) : null}
                  </View>
                  {order.myOffer ? (
                    <View style={[s.row, { marginTop: 12 }]}>
                      <View style={s.flex}>
                        <Text style={[s.personName, { color: colors.accentText }]}>{t("Вы предложили {0}", [tenge(order.myOffer.price)])}</Text>
                        <Text style={s.personSub}>{t("Ждём ответа клиента")}</Text>
                      </View>
                      <TouchableOpacity
                        style={[s.ghost, { minHeight: 44 }]}
                        disabled={busy || Boolean(active)}
                        onPress={() => openOffer(order)}
                        accessibilityRole="button"
                      >
                        <Text style={s.ghostText}>{t("Изменить")}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => withdraw(order)}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel={t("Отозвать цену")}
                      >
                        <RoundIcon name="close" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[s.primary, { marginTop: 12, minHeight: 50 }, (busy || active) && s.disabled]}
                      disabled={busy || Boolean(active)}
                      onPress={() => openOffer(order)}
                      accessibilityRole="button"
                    >
                      <Text style={s.primaryText}>{t("Предложить цену")}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))
            )}
          </>
        ) : null}

        <Modal visible={Boolean(offering)} transparent animationType="fade" onRequestClose={() => setOffering(null)}>
          <Pressable
            style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'flex-end' }}
            onPress={() => setOffering(null)}
          >
            <Pressable
              style={{
                backgroundColor: colors.sheet,
                borderTopLeftRadius: 28,
                borderTopRightRadius: 28,
                padding: 20,
                paddingBottom: 32,
              }}
            >
              <Text style={[s.personName, { fontSize: 18, marginBottom: 4 }]}>{t("Ваша цена")}</Text>
              <Text style={[s.hint, { marginBottom: 14 }]}>{t("Клиент предложил {0}. Можно согласиться или назвать свою.", [tenge(offering?.price)])}</Text>
              <View style={s.priceField}>
                <TextInput
                  style={s.priceInput}
                  value={price}
                  onChangeText={(text) => setPrice(text.replace(/\D/g, '').slice(0, 7))}
                  keyboardType="number-pad"
                  autoFocus
                  accessibilityLabel={t("Ваша цена в тенге")}
                />
                <Text style={s.priceUnit}>₸</Text>
              </View>
              <View style={[s.choiceRow, { marginBottom: 12 }]}>
                {STEPS_UP.map((step) => (
                  <TouchableOpacity
                    key={step}
                    style={[s.choiceChip, { minHeight: 42 }]}
                    onPress={() => setPrice(String(Math.round(Number(offering?.price || 0)) + step))}
                    accessibilityRole="button"
                  >
                    <Text style={s.choiceText}>+{step}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={s.input}
                value={comment}
                onChangeText={setComment}
                placeholder={t("Комментарий, например: «Буду через 20 минут»")}
                placeholderTextColor={colors.textTertiary}
                maxLength={200}
              />
              <TouchableOpacity
                style={[s.primary, busy && s.disabled]}
                disabled={busy}
                onPress={() => sendOffer().catch(() => null)}
                accessibilityRole="button"
              >
                <Text style={s.primaryText}>
                  {busy ? t("Отправляем…") : t("Предложить {0}", [tenge(price)])}
                </Text>
              </TouchableOpacity>
            </Pressable>
          </Pressable>
        </Modal>
      </ServiceScreen>
    </FadeInScreen>
  );
};
