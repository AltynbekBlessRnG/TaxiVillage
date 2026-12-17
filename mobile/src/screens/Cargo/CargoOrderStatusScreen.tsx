import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '../../theme/Typography';
import { ActivityIndicator, Linking, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { Avatar, RoundIcon } from '../../components/Sheet/SheetParts';
import { VerifiedBadge } from '../../components/VerifiedBadge';
import { FadeInScreen } from '../../components/FadeInScreen';
import { showAlert } from '../../components/AppAlert';
import { apiErrorText, CARGO_STATUS_LABELS, cargoApi, tenge, type CargoOffer, type CargoOrder } from '../../api/cargo';
import { colors } from '../../theme/colors';
import { cargoStyles as s } from './cargoStyles';
import { CargoSummary, driverCarText } from './CargoParts';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'CargoOrderStatus'>;

/** Offers arrive by push too, but the list must fill in while it is open. */
const POLL_MS = 5000;

export const CargoOrderStatusScreen: React.FC<Props> = ({ navigation, route }) => {
  const { orderId } = route.params;
  const [order, setOrder] = useState<CargoOrder | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(
    () =>
      cargoApi
        .get(orderId)
        .then(setOrder)
        .catch(() => null),
    [orderId],
  );

  useFocusEffect(
    useCallback(() => {
      load();
      timer.current = setInterval(load, POLL_MS);
      return () => {
        if (timer.current) clearInterval(timer.current);
      };
    }, [load]),
  );

  // Nothing left to wait for once the job is over.
  useEffect(() => {
    if (order && ['COMPLETED', 'CANCELED'].includes(order.status) && timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }, [order]);

  const accept = (offer: CargoOffer) => {
    showAlert(
      t("Выбрать за {0}?", [tenge(offer.price)]),
      t("{0} получит ваш номер и приедет. Остальным водителям придёт отказ.", [offer.driver?.fullName || 'Водитель']),
      [
        { text: t("Нет"), style: 'cancel' },
        {
          text: t("Выбрать"),
          onPress: async () => {
            setBusy(offer.id);
            try {
              setOrder(await cargoApi.accept(orderId, offer.id));
            } catch (error) {
              showAlert(t("Не получилось"), apiErrorText(error, t("Не удалось выбрать водителя")));
              load();
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const cancel = () => {
    showAlert(t("Отменить заказ?"), t("Водители, которые предложили цену, получат уведомление."), [
      { text: t("Нет"), style: 'cancel' },
      {
        text: t("Отменить"),
        style: 'destructive',
        onPress: async () => {
          setBusy('cancel');
          try {
            setOrder(await cargoApi.cancel(orderId));
          } catch (error) {
            showAlert(t("Не получилось"), apiErrorText(error, t("Не удалось отменить заказ")));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  if (!order) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.accent} title={t("Грузовое")} />
      </FadeInScreen>
    );
  }

  const statusColor =
    order.status === 'CANCELED'
      ? colors.dangerText
      : order.status === 'COMPLETED'
        ? colors.successText
        : colors.accentText;
  const offers = (order.offers || []).filter((offer) => offer.status === 'PENDING');
  const canCancel = order.status === 'OPEN' || order.status === 'ASSIGNED';

  return (
    <FadeInScreen>
      <ServiceScreen
        asSheet
        accentColor={colors.accent}
        title={t("Грузовое")}
        onBack={() => navigation.navigate('PassengerHome', {})}
        footer={
          canCancel ? (
            <TouchableOpacity
              style={[s.ghost, busy === 'cancel' && s.disabled]}
              onPress={cancel}
              disabled={busy === 'cancel'}
              accessibilityRole="button"
            >
              <Text style={s.ghostText}>{busy === 'cancel' ? t("Отменяем…") : t("Отменить заказ")}</Text>
            </TouchableOpacity>
          ) : undefined
        }
      >
        <View style={s.card}>
          <View style={s.statusRow}>
            <View style={[s.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[s.statusText, { color: statusColor }]}>
              {order.expired ? t("Никто не откликнулся, заказ закрыт") : CARGO_STATUS_LABELS[order.status]}
            </Text>
          </View>
          <CargoSummary
            order={order}
            price={order.finalPrice}
            priceLabel={order.finalPrice ? t("Договорились") : t("Ваша цена")}
          />
        </View>

        {order.driver ? (
          <View style={[s.card, s.row]}>
            <Avatar name={order.driver.fullName} size={48} />
            <View style={s.flex}>
              <Text style={s.personName} numberOfLines={1}>
                {order.driver.fullName || t("Водитель")}
              </Text>
              <Text style={s.personSub} numberOfLines={1}>
                {driverCarText(order.driver) || t("Машина не указана")}
              </Text>
              <VerifiedBadge verified={order.driver.documentsVerified} />
            </View>
            {order.driver.user?.phone && order.status !== 'COMPLETED' && order.status !== 'CANCELED' ? (
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${order.driver?.user?.phone}`).catch(() => null)}
                accessibilityRole="button"
                accessibilityLabel={t("Позвонить водителю {0}", [order.driver.user.phone])}
              >
                <RoundIcon name="call-outline" accent />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {order.status === 'OPEN' && !order.expired ? (
          <>
            <Text style={s.sectionLabel}>
              {offers.length > 0 ? t("Предложения водителей: {0}", [offers.length]) : t("Предложения водителей")}
            </Text>
            {offers.length === 0 ? (
              <View style={[s.card, s.empty]}>
                <ActivityIndicator color={colors.accent} />
                <Text style={s.emptyTitle}>{t("Водители смотрят ваш заказ")}</Text>
                <Text style={[s.hint, { textAlign: 'center' }]}>
                  {t("Как только кто-то предложит цену, она появится здесь, и придёт уведомление.")}</Text>
              </View>
            ) : (
              offers.map((offer) => {
                const cheaper = Number(offer.price) <= Number(order.price);
                return (
                  <View key={offer.id} style={s.card}>
                    <View style={s.row}>
                      <Avatar name={offer.driver?.fullName} />
                      <View style={s.flex}>
                        <Text style={s.personName} numberOfLines={1}>
                          {offer.driver?.fullName || t("Водитель")}
                        </Text>
                        <Text style={s.personSub} numberOfLines={1}>
                          {driverCarText(offer.driver) || t("Машина не указана")}
                        </Text>
                        <View style={[s.row, { gap: 6, marginTop: 2 }]}>
                          <Ionicons name="star" size={13} color={colors.highlight} />
                          <Text style={s.priceSmall}>{Number(offer.driver?.rating ?? 5).toFixed(1)}</Text>
                          <VerifiedBadge verified={offer.driver?.documentsVerified} />
                        </View>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.price}>{tenge(offer.price)}</Text>
                        <Text style={[s.priceSmall, cheaper && { color: colors.successText }]}>
                          {cheaper ? t("Ваша цена или ниже") : `+${tenge(Number(offer.price) - Number(order.price))}`}
                        </Text>
                      </View>
                    </View>
                    {offer.comment ? <Text style={[s.hint, { marginTop: 10 }]}>«{offer.comment}»</Text> : null}
                    <TouchableOpacity
                      style={[s.primary, { marginTop: 12, minHeight: 50 }, busy === offer.id && s.disabled]}
                      onPress={() => accept(offer)}
                      disabled={Boolean(busy)}
                      accessibilityRole="button"
                      accessibilityLabel={t("Выбрать водителя за {0}", [tenge(offer.price)])}
                    >
                      <Text style={s.primaryText}>{busy === offer.id ? t("Выбираем…") : t("Выбрать")}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </>
        ) : null}
      </ServiceScreen>
    </FadeInScreen>
  );
};
