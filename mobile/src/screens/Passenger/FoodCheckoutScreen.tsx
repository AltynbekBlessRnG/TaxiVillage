import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import {
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Location from 'expo-location';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { Ionicons } from '@expo/vector-icons';
import { ServiceScreen } from '../../components/ServiceScreen';
import { resolveAddressForPoint } from '../../api/places';
import { usePassengerFlowStore } from './home/usePassengerFlowStore';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'FoodCheckout'>;
type PaymentMethod = 'CASH' | 'KASPI_TRANSFER';

const createIdempotencyKey = () =>
  `food-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export const FoodCheckoutScreen: React.FC<Props> = ({ navigation, route }) => {
  const { total, items } = route.params;
  // Start from where the app already placed the person on the map, so the
  // usual case — delivery home — needs no typing at all.
  const pickup = usePassengerFlowStore.getState();
  const knownPoint = pickup.fromCoord && pickup.fromLocationPrecision === 'EXACT'
    && !/Определяем|Откуда вас|Точка на карте/.test(pickup.fromAddress)
    ? pickup
    : null;
  const [address, setAddress] = useState(knownPoint?.fromAddress ?? '');
  const [comment, setComment] = useState('');
  const [deliveryCoords, setDeliveryCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(knownPoint?.fromCoord ?? null);
  const [promoCode, setPromoCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [deliveryFee, setDeliveryFee] = useState(700);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [loading, setLoading] = useState(false);
  const idempotencyKey = useRef(createIdempotencyKey());
  const [modal, setModal] = useState({
    visible: false,
    title: '',
    message: '',
  });

  // From the dishes themselves, not from what the cart passed: the cart
  // used to send its total with its own delivery already inside.
  const subtotal = items.reduce((sum, item) => sum + Number(item.price) * item.qty, 0) || Number(total || 0);
  const finalTotal = Math.max(subtotal - discountAmount + deliveryFee, 0);

  useEffect(() => {
    apiClient
      .get(`/merchants/${route.params.restaurantId}/menu`)
      .then((response) => {
        const fee = Number(response.data?.deliveryFee);
        if (Number.isFinite(fee)) setDeliveryFee(fee);
      })
      .catch(() => null);
  }, [route.params.restaurantId]);

  const showError = (title: string, message: string) =>
    setModal({ visible: true, title, message });

  const validatePromo = async () => {
    if (!promoCode.trim()) {
      setDiscountAmount(0);
      return;
    }
    try {
      const response = await apiClient.post('/food-orders/validate-promo', {
        merchantId: route.params.restaurantId,
        promoCode: promoCode.trim(),
        items: items.map((item) => ({
          menuItemId: item.menuItemId,
          qty: item.qty,
        })),
      });
      setDiscountAmount(Number(response.data.discountAmount || 0));
      setDeliveryFee(Number(response.data.deliveryFee || deliveryFee));
    } catch (error: any) {
      setDiscountAmount(0);
      const message = error?.response?.data?.message;
      showError(
        t("Промокод не применён"),
        Array.isArray(message) ? message.join(', ') : message || t("Проверьте код."),
      );
    }
  };

  const locateMe = async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      showError(
        t("Геолокация не разрешена"),
        t("Можно продолжить и ввести адрес и ориентир вручную."),
      );
      return;
    }
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const coords = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
    };
    setDeliveryCoords(coords);
    // The same naming as the taxi pickup: house number from Google, landmark
    // from our directory; the device geocoder spelled Usharal its own way.
    const named = await resolveAddressForPoint(coords.lat, coords.lng).catch(() => '');
    if (named && named !== 'Точка на карте') {
      setAddress(named);
    }
  };

  const submitOrder = async () => {
    if (!address.trim()) {
      showError(t("Нужен адрес"), t("Укажите адрес доставки перед отправкой заказа."));
      return;
    }
    setLoading(true);
    try {
      const response = await apiClient.post(
        '/food-orders',
        {
          merchantId: route.params.restaurantId,
          deliveryAddress: address.trim(),
          deliveryLat: deliveryCoords?.lat,
          deliveryLng: deliveryCoords?.lng,
          comment: comment.trim() || undefined,
          paymentMethod,
          promoCode: promoCode.trim() || undefined,
          items: items.map((item) => ({
            menuItemId: item.menuItemId,
            qty: item.qty,
          })),
        },
        { headers: { 'Idempotency-Key': idempotencyKey.current } },
      );
      if (!response.data?.id) {
        throw new Error(t("Backend не вернул id заказа"));
      }
      navigation.replace('FoodOrderStatus', { orderId: response.data.id });
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message;
      showError(
        t("Не удалось создать заказ"),
        Array.isArray(message)
          ? message.join(', ')
          : message || t("Проверьте соединение и попробуйте снова."),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <ServiceScreen
      asSheet
      accentColor={colors.food}
      title={t("Оформление")}
      onBack={() => navigation.goBack()}
      footer={
        <TouchableOpacity
          style={[styles.orderButton, loading && styles.orderButtonBusy]}
          activeOpacity={0.9}
          disabled={loading}
          onPress={() => {
            submitOrder().catch(() => null);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("Заказать за {0} тенге", [Math.round(finalTotal)])}
        >
          <Text style={styles.orderText}>{loading ? t("Отправляем…") : t("Заказать")}</Text>
          {!loading ? <Text style={styles.orderText}>{Math.round(finalTotal)} ₸</Text> : null}
        </TouchableOpacity>
      }
    >
      {/* Where to: one card, the pin, the address as an input, the locate button. */}
      <View style={styles.addressCard}>
        <Ionicons name="location-outline" size={22} color={colors.foodText} />
        <View style={styles.flex}>
          <Text style={styles.label}>{t("Куда привезти")}</Text>
          <TextInput
            value={address}
            onChangeText={(value) => {
              setAddress(value);
              setDeliveryCoords(null);
            }}
            style={[styles.addressInput, !address && styles.addressInputEmpty]}
            placeholder={t("Улица, дом, ориентир")}
            placeholderTextColor={colors.textTertiary}
            accessibilityLabel={t("Адрес доставки")}
          />
        </View>
        <TouchableOpacity
          style={[styles.locateButton, deliveryCoords && styles.locateButtonOn]}
          onPress={() => {
            locateMe().catch(() => null);
          }}
          accessibilityRole="button"
          accessibilityLabel={deliveryCoords ? t("Геопозиция выбрана") : t("Использовать мою геопозицию")}
        >
          <Ionicons
            name={deliveryCoords ? 'navigate' : 'locate-outline'}
            size={20}
            color={deliveryCoords ? colors.onFood : colors.text}
          />
        </TouchableOpacity>
      </View>

      <TextInput
        value={comment}
        onChangeText={setComment}
        style={styles.input}
        placeholder={t("Комментарий: подъезд, ориентир")}
        placeholderTextColor={colors.textTertiary}
        multiline
      />

      <Text style={styles.section}>{t("Оплата")}</Text>
      <View style={styles.choiceRow}>
        {([
          ['CASH', 'Наличными', 'cash-outline'],
          ['KASPI_TRANSFER', 'Перевод Kaspi', 'phone-portrait-outline'],
        ] as const).map(([value, label, icon]) => {
          const active = paymentMethod === value;
          return (
            <TouchableOpacity
              key={value}
              style={[styles.choiceButton, active && styles.choiceButtonActive]}
              onPress={() => setPaymentMethod(value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Ionicons name={icon} size={18} color={active ? colors.onFood : colors.sheetTextSecondary} />
              <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.hint}>{t("Платите курьеру или заведению, приложение деньги не списывает.")}</Text>

      <View style={styles.promoRow}>
        <TextInput
          value={promoCode}
          onChangeText={(value) => {
            setPromoCode(value.toUpperCase());
            setDiscountAmount(0);
          }}
          style={[styles.input, styles.promoInput]}
          placeholder={t("Промокод")}
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="characters"
        />
        <TouchableOpacity
          style={styles.promoButton}
          onPress={() => {
            validatePromo().catch(() => null);
          }}
          accessibilityRole="button"
        >
          <Text style={styles.promoButtonText}>{t("Применить")}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.totalCard}>
        <Text style={styles.totalBreakdown}>
          {t("Блюда")}{" "}{Math.round(subtotal)} {" "}{t("₸ + доставка")}{" "}{Math.round(deliveryFee)} ₸
          {discountAmount > 0 ? t(" − скидка {0} ₸", [Math.round(discountAmount)]) : ''}
        </Text>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{t("Итого")}</Text>
          <Text style={styles.totalValue}>{Math.round(finalTotal)} ₸</Text>
        </View>
      </View>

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
  flex: { flex: 1, minWidth: 0 },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  label: {
    color: colors.sheetTextSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  addressInput: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    paddingVertical: 2,
    paddingHorizontal: 0,
  },
  // The hint in plain weight, so an empty field never reads as filled in.
  addressInputEmpty: {
    fontWeight: '400',
  },
  locateButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locateButtonOn: {
    backgroundColor: colors.food,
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
  section: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 18,
    marginBottom: 10,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  choiceButton: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceButtonActive: {
    backgroundColor: colors.food,
    borderColor: colors.food,
  },
  choiceText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '700',
  },
  choiceTextActive: {
    color: colors.onFood,
    fontWeight: '800',
  },
  hint: {
    color: colors.sheetTextSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  promoRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
    marginBottom: 12,
  },
  promoInput: {
    flex: 1,
    textAlignVertical: 'center',
  },
  promoButton: {
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  totalCard: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  totalBreakdown: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  totalLabel: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  totalValue: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
  },
  orderButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  orderButtonBusy: {
    justifyContent: 'center',
    opacity: 0.8,
  },
  orderText: {
    color: colors.textInverse,
    fontSize: 16,
    fontWeight: '900',
  },
}));
