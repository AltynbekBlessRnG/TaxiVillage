import React, { useEffect, useRef, useState } from 'react';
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
import { ServiceScreen } from '../../components/ServiceScreen';
import { AddressField, knownPassengerAddress, type AddressValue } from '../../components/Sheet/AddressField';
import { formatPhoneInput, toE164 } from '../../utils/phone';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'FoodCheckout'>;

const createIdempotencyKey = () =>
  `food-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export const FoodCheckoutScreen: React.FC<Props> = ({ navigation, route }) => {
  const { total, items } = route.params;
  // Start from where the app already placed the person on the map, so the
  // usual case — delivery home — needs no typing at all.
  const [address, setAddress] = useState<AddressValue>(knownPassengerAddress);
  const [comment, setComment] = useState('');
  const [promoCode, setPromoCode] = useState('');
  // The restaurant sends a Kaspi invoice to this number; usually one's own.
  const [kaspiPhone, setKaspiPhone] = useState('');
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

  useEffect(() => {
    apiClient
      .get('/users/me')
      .then((response) => {
        const own = formatPhoneInput(response.data?.phone || '');
        setKaspiPhone((typed) => typed || own);
      })
      .catch(() => null);
  }, []);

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

  const submitOrder = async () => {
    if (!address.address.trim()) {
      showError(t("Нужен адрес"), t("Укажите адрес доставки перед отправкой заказа."));
      return;
    }
    const invoicePhone = toE164(kaspiPhone);
    if (!invoicePhone) {
      showError(t("Нужен номер Kaspi"), t("Напишите номер, на который заведение пришлёт счёт."));
      return;
    }
    setLoading(true);
    try {
      const response = await apiClient.post(
        '/food-orders',
        {
          merchantId: route.params.restaurantId,
          deliveryAddress: address.address.trim(),
          deliveryLat: address.coords?.lat,
          deliveryLng: address.coords?.lng,
          comment: comment.trim() || undefined,
          paymentMethod: 'KASPI_TRANSFER',
          kaspiPhone: invoicePhone,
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
      <AddressField
        label={t("Куда привезти")}
        value={address}
        onChange={setAddress}
        color={colors.food}
        onColor={colors.onFood}
        onLocateDenied={() =>
          showError(t("Геолокация не разрешена"), t("Можно продолжить и ввести адрес и ориентир вручную."))
        }
      />

      <TextInput
        value={comment}
        onChangeText={setComment}
        style={styles.input}
        placeholder={t("Комментарий: подъезд, ориентир")}
        placeholderTextColor={colors.textTertiary}
        multiline
      />

      <Text style={styles.section}>{t("Оплата в Kaspi")}</Text>
      <TextInput
        value={kaspiPhone}
        onChangeText={(value) => setKaspiPhone(formatPhoneInput(value))}
        style={[styles.input, styles.singleLine]}
        placeholder="+7 705 123 45 67"
        placeholderTextColor={colors.textTertiary}
        keyboardType="phone-pad"
        accessibilityLabel={t("Номер Kaspi для счёта")}
      />
      <Text style={styles.hint}>
        {t("Заведение пришлёт счёт на этот номер (удалёнку). Оплатите его в Kaspi, и заказ начнут готовить.")}
      </Text>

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
  singleLine: { textAlignVertical: 'center' },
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
