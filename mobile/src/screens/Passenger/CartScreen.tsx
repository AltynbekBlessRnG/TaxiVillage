import React, { useEffect, useMemo, useState } from 'react';
import { Text } from '../../theme/Typography';
import {
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { ServiceScreen } from '../../components/ServiceScreen';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { colors, themed } from '../../theme/colors';
import { apiClient } from '../../api/client';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'Cart'>;

export const CartScreen: React.FC<Props> = ({ navigation, route }) => {
  const { restaurantId, restaurantName, merchantWhatsAppPhone, items } = route.params;
  const [cartItems, setCartItems] = useState(items);
  const subtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + parseInt(item.price, 10) * item.qty, 0),
    [cartItems],
  );
  // The place's own fee, the one the server charges; a fixed 1200 here
  // disagreed with checkout and with the bill.
  const [delivery, setDelivery] = useState<number | null>(null);
  useEffect(() => {
    apiClient
      .get(`/merchants/${restaurantId}/menu`)
      .then((response) => {
        const fee = Number(response.data?.deliveryFee);
        setDelivery(Number.isFinite(fee) ? fee : null);
      })
      .catch(() => null);
  }, [restaurantId]);
  const total = subtotal + (delivery ?? 0);

  const updateQty = (menuItemId: string, delta: number) => {
    setCartItems((current) =>
      current
        .map((item) =>
          item.menuItemId === menuItemId ? { ...item, qty: Math.max(item.qty + delta, 0) } : item,
        )
        .filter((item) => item.qty > 0),
    );
  };

  const empty = cartItems.length === 0;

  return (
    <ServiceScreen
      asSheet
      accentColor={colors.food}
      title={t("Корзина")}
      onBack={() => navigation.goBack()}
      footer={
        <TouchableOpacity
          style={[styles.checkoutButton, empty && styles.checkoutButtonOff]}
          activeOpacity={0.9}
          disabled={empty}
          accessibilityRole="button"
          onPress={() =>
            navigation.navigate('FoodCheckout', {
              restaurantId,
              restaurantName,
              merchantWhatsAppPhone,
              // Dishes only: checkout adds delivery itself.
              total: `${subtotal}`,
              items: cartItems,
            })
          }
        >
          <Text style={[styles.checkoutText, empty && styles.checkoutTextOff]}>
            {empty ? t("Корзина пуста") : t("Оформить заказ")}
          </Text>
        </TouchableOpacity>
      }
    >
      {empty ? (
        <View style={styles.empty}>
          <Ionicons name="bag-outline" size={40} color={colors.sheetTextSecondary} />
          <Text style={styles.emptyText}>{t("Вы убрали все блюда. Вернитесь в меню, чтобы выбрать.")}</Text>
        </View>
      ) : (
        <>
          <View style={styles.card}>
            {cartItems.map((item, index) => (
              <View key={item.menuItemId} style={[styles.row, index > 0 && styles.rowDivider]}>
                <FoodCoverArt
                  seed={item.menuItemId}
                  hints={[item.name, restaurantName]}
                  emojiSize={26}
                  centered
                  style={styles.thumb}
                  imageStyle={styles.thumbInner}
                />
                <View style={styles.rowMeta}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.rowSubtitle}>{Math.round(Number(item.price))} ₸</Text>
                </View>
                <View style={styles.stepper}>
                  <TouchableOpacity
                    hitSlop={4}
                    style={[styles.stepperButton, styles.stepperButtonGhost]}
                    onPress={() => updateQty(item.menuItemId, -1)}
                    accessibilityRole="button"
                    accessibilityLabel={t("Убрать одну порцию: {0}", [item.name])}
                  >
                    <Ionicons name="remove" size={20} color={colors.text} />
                  </TouchableOpacity>
                  <Text style={styles.stepperValue}>{item.qty}</Text>
                  <TouchableOpacity
                    hitSlop={4}
                    style={styles.stepperButton}
                    onPress={() => updateQty(item.menuItemId, 1)}
                    accessibilityRole="button"
                    accessibilityLabel={t("Добавить ещё одну порцию: {0}", [item.name])}
                  >
                    <Ionicons name="add" size={20} color={colors.onFood} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>

          <View style={[styles.card, styles.totalCard]}>
            <Text style={styles.totalBreakdown}>
              {t("Блюда")}{" "}{subtotal} {" "}{t("₸ + доставка")}{" "}{delivery === null ? '…' : `${delivery} ₸`}
            </Text>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>{t("Итого")}</Text>
              <Text style={styles.totalValue}>{total} ₸</Text>
            </View>
          </View>
        </>
      )}
    </ServiceScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    paddingVertical: 4,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  thumb: {
    width: 52,
    height: 52,
    borderRadius: 14,
    overflow: 'hidden',
  },
  thumbInner: {
    borderRadius: 14,
  },
  rowMeta: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  rowSubtitle: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.food,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonGhost: {
    backgroundColor: colors.sheetRaised,
  },
  stepperValue: {
    minWidth: 18,
    textAlign: 'center',
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  totalCard: {
    paddingVertical: 14,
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
  checkoutButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutButtonOff: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  checkoutText: {
    color: colors.textInverse,
    fontSize: 16,
    fontWeight: '900',
  },
  checkoutTextOff: {
    color: colors.sheetTextSecondary,
    fontWeight: '700',
  },
  empty: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 48,
    paddingHorizontal: 20,
  },
  emptyText: {
    color: colors.sheetTextSecondary,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
}));
