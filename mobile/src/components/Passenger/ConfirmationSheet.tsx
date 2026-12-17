import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput, typeStyle } from '../../theme/Typography';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { TouchableOpacity } from '../Touchable';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet, {
  BottomSheetTextInput,
  BottomSheetScrollView,
} from '@gorhom/bottom-sheet';
import type { RideQuote } from '../../screens/Passenger/home/useRideQuote';
import { showAlert } from '../../components/AppAlert';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

/** Steps the passenger can nudge the price by, in tenge. */
const PRICE_STEP = 100;

interface Props {
  serviceType?: 'taxi' | 'courier';
  rideQuote?: RideQuote | null;
  fromAddress: string;
  toAddress: string;
  fromLocationPrecision?: 'EXACT' | 'LANDMARK_TEXT';
  toLocationPrecision?: 'EXACT' | 'LANDMARK_TEXT';
  price: string;
  setPrice: (t: string) => void;
  onOrder: () => void;
  onEditAddress: () => void;
  onSwipeDown: () => void;
  loading: boolean;
  comment: string;
  setComment: (t: string) => void;
  stops: Array<{ address: string; lat: number; lng: number }>;
  onAddStop: () => void;
  isAddStopDisabled?: boolean;
  onRemoveStop?: (index: number) => void;
  itemDescription?: string;
  setItemDescription?: (t: string) => void;
  packageWeight?: string;
  setPackageWeight?: (t: string) => void;
  packageSize?: string;
  setPackageSize?: (t: string) => void;
}

export const ConfirmationSheet: React.FC<Props> = ({
  serviceType = 'taxi',
  rideQuote = null,
  fromAddress,
  toAddress,
  fromLocationPrecision = 'EXACT',
  toLocationPrecision = 'EXACT',
  price,
  setPrice,
  onOrder,
  onEditAddress,
  onSwipeDown,
  loading,
  comment,
  setComment,
  stops,
  onAddStop,
  isAddStopDisabled,
  onRemoveStop,
  itemDescription,
  setItemDescription,
  packageWeight,
  setPackageWeight,
  packageSize,
  setPackageSize,
}) => {
  const [isCommentModalVisible, setCommentModalVisible] = useState(false);
  const [tempComment, setTempComment] = useState(comment);
  const [isKeyboardVisible, setKeyboardVisible] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  const snapPoints = useMemo(() => {
    // The order button sits at the bottom of a fixed-height sheet. On short
    // phones (iPhone SE) the same share of the screen cuts it off, so the
    // sheet takes more of the screen there.
    const share = (percent: number) =>
      `${windowHeight < 740 ? Math.min(percent + 14, 88) : percent}%`;
    if (isKeyboardVisible) {
      return serviceType === 'courier' ? [share(78)] : [share(72)];
    }

    if (serviceType === 'courier') {
      return [share(52)];
    }
    // The promo card adds a row; without the extra room it pushes the order
    // button under the bottom edge.
    return [rideQuote?.promo?.active ? share(52) : share(44)];
  }, [isKeyboardVisible, serviceType, rideQuote?.promo?.active, windowHeight]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSubscription = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSubscription = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  // Prefill the suggested price, and again whenever the route changes: an
  // offer made for the old route is wrong for the new one (a far-away first
  // pick must not leave a 4000 ₸ price on a 2 km ride). While the route stays
  // the same, a number the passenger typed is left alone.
  const prefilledRouteRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rideQuote) {
      return;
    }
    const routeKey = `${rideQuote.distanceKm}:${rideQuote.suggestedPrice}`;
    if (prefilledRouteRef.current === routeKey) {
      return;
    }
    const isFirstQuote = prefilledRouteRef.current === null;
    prefilledRouteRef.current = routeKey;
    if (isFirstQuote && price) {
      return;
    }
    setPrice(String(rideQuote.suggestedPrice));
  }, [rideQuote, price, setPrice]);

  const adjustPrice = (delta: number) => {
    const current = parseInt(price, 10) || rideQuote?.suggestedPrice || 0;
    const floor = rideQuote?.minPrice ?? PRICE_STEP;
    setPrice(String(Math.max(floor, current + delta)));
  };

  const promo = rideQuote?.promo;
  const promoLine = useMemo(() => {
    if (!promo?.active) {
      return null;
    }
    if (promo.nextCashback) {
      const offered = parseInt(price, 10) || rideQuote?.suggestedPrice || 0;
      const cashback = Math.min(promo.cap, offered);
      return {
        free: true,
        title: t("Вернём {0} ₸ на бонусы", [cashback]),
        body: t("Водителю платите как обычно. Кэшбэков осталось: {0} из {1}", [promo.cashbackLeft, promo.maxCashbacks]),
      };
    }
    if (promo.routeTooShort) {
      return {
        free: false,
        title: t("За короткую поездку кэшбэка нет"),
        body: t("Кэшбэк дают за поездку от 500 м. Он останется на следующую"),
      };
    }
    if (promo.budgetExhausted) {
      return {
        free: false,
        title: t("Кэшбэк на эту неделю закончился"),
        body: t("Ваш кэшбэк не сгорит, пока идёт акция"),
      };
    }
    if (promo.cashbackLeft > 0) {
      return {
        free: false,
        title: t("За следующую поездку будет кэшбэк"),
        body: t("Доедьте до конца, и за следующую вернём до {0} ₸", [promo.cap]),
      };
    }
    return null;
  }, [promo, price, rideQuote?.suggestedPrice]);

  const handleSaveComment = () => {
    setComment(tempComment);
    setCommentModalVisible(false);
  };

  const handleStopPress = (index: number, address: string) => {
    showAlert(t("Удалить заезд?"), address, [
      { text: t("Отмена"), style: 'cancel' },
      { text: t("Удалить"), style: 'destructive', onPress: () => onRemoveStop?.(index) },
    ]);
  };

  return (
    <>
      <View style={styles.fullOverlay} pointerEvents="box-none">
        <BottomSheet
          index={0}
          snapPoints={snapPoints}
          enablePanDownToClose
          onClose={onSwipeDown}
          handleIndicatorStyle={styles.handle}
          backgroundStyle={styles.sheetBackground}
          keyboardBehavior="interactive"
          keyboardBlurBehavior="restore"
          android_keyboardInputMode="adjustResize"
          enableDynamicSizing={false}
        >
          <BottomSheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            <View style={styles.addressBox}>
              <View style={styles.routeRow}>
                <View style={styles.pickupDot} />
                <TouchableOpacity style={styles.addressContainer} onPress={onEditAddress}>
                  <Text style={styles.routeLabel}>{t("Откуда")}</Text>
                  <Text style={styles.addressText} numberOfLines={1}>
                    {t(fromAddress)}
                  </Text>
                  {fromLocationPrecision === 'LANDMARK_TEXT' ? (
                    <View style={styles.precisionBadge}>
                      <Text style={styles.precisionBadgeText}>{t("Ориентир")}</Text>
                    </View>
                  ) : null}
                  {comment ? (
                    <Text style={styles.commentText} numberOfLines={1}>
                      {comment}
                    </Text>
                  ) : null}
                </TouchableOpacity>
                <TouchableOpacity
                  hitSlop={2}
                  style={styles.sideActionBtn}
                  onPress={() => {
                    setTempComment(comment);
                    setCommentModalVisible(true);
                  }}
                >
                  <Text style={styles.sideActionText}>{t("Комментарий")}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.divider} />

              <View style={styles.routeRow}>
                <View style={styles.destinationSquare} />
                <TouchableOpacity
                  style={styles.addressContainer}
                  onPress={onEditAddress}
                  // The stop "✕" buttons sit inside this one, where a screen
                  // reader cannot reach them; offer their removal as actions.
                  accessibilityActions={
                    serviceType === 'taxi'
                      ? stops.map((stop, index) => ({
                          name: `removeStop${index}`,
                          label: t("Убрать заезд: {0}", [stop.address]),
                        }))
                      : undefined
                  }
                  onAccessibilityAction={(event) => {
                    const match = /^removeStop(\d+)$/.exec(event.nativeEvent.actionName);
                    if (match) {
                      const index = Number(match[1]);
                      handleStopPress(index, stops[index]?.address ?? '');
                    }
                  }}
                >
                  <Text style={styles.routeLabel}>{t("Куда")}</Text>
                  <Text style={styles.addressText} numberOfLines={1}>
                    {toAddress || (serviceType === 'courier' ? t("Куда доставить?") : t("Куда едем?"))}
                  </Text>
                  {toLocationPrecision === 'LANDMARK_TEXT' ? (
                    <View style={styles.precisionBadge}>
                      <Text style={styles.precisionBadgeText}>{t("Ориентир")}</Text>
                    </View>
                  ) : null}
                  {serviceType === 'taxi' &&
                    stops.map((stop, index) => (
                      <View key={`${stop.address}-${index}`} style={styles.stopRow}>
                        <Text style={styles.stopsText} numberOfLines={1}>{t("Заезд: {0}", [stop.address])}</Text>
                        <TouchableOpacity
                          style={styles.stopRemoveBtn}
                          onPress={() => handleStopPress(index, stop.address)}
                          hitSlop={10}
                        >
                          <Ionicons name="close" size={12} color={colors.textTertiary} style={styles.stopRemoveText} />
                        </TouchableOpacity>
                      </View>
                    ))}
                </TouchableOpacity>

                {serviceType === 'taxi' && stops.length < 3 ? (
                  <TouchableOpacity
                    hitSlop={2}
                    style={[styles.sideActionBtn, styles.plusBtn, isAddStopDisabled && styles.actionBtnDisabled]}
                    onPress={onAddStop}
                    disabled={isAddStopDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={t("Добавить заезд")}
                    accessibilityState={{ disabled: isAddStopDisabled }}
                  >
                    <Ionicons name="add" size={20} color={colors.text} style={styles.plusText} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {serviceType === 'courier' ? (
              <View style={styles.courierFields}>
                <BottomSheetTextInput
                  style={typeStyle(styles.courierInput)}
                  placeholder={t("Что доставить?")}
                  placeholderTextColor={colors.textTertiary}
                  value={itemDescription}
                  onChangeText={(text) => setItemDescription?.(text)}
                />
                <View style={styles.courierRow}>
                  <BottomSheetTextInput
                    style={typeStyle([styles.courierInput, styles.courierInputHalf])}
                    placeholder={t("Вес")}
                    placeholderTextColor={colors.textTertiary}
                    value={packageWeight}
                    onChangeText={(text) => setPackageWeight?.(text)}
                  />
                  <BottomSheetTextInput
                    style={typeStyle([styles.courierInput, styles.courierInputHalf])}
                    placeholder={t("Размер")}
                    placeholderTextColor={colors.textTertiary}
                    value={packageSize}
                    onChangeText={(text) => setPackageSize?.(text)}
                  />
                </View>
              </View>
            ) : null}

            <View style={styles.priceCard}>
              <View style={styles.priceRow}>
                {serviceType === 'taxi' ? (
                  <TouchableOpacity
                    hitSlop={3}
                    style={styles.stepperBtn}
                    onPress={() => adjustPrice(-PRICE_STEP)}
                    accessibilityRole="button"
                    accessibilityLabel={t("Уменьшить цену на {0} тенге", [PRICE_STEP])}
                  >
                    <Ionicons name="remove" size={19} color={colors.text} style={styles.stepperText} />
                  </TouchableOpacity>
                ) : null}
                <View style={styles.amount}>
                  <BottomSheetTextInput
                    style={typeStyle(styles.priceInput)}
                    accessibilityLabel={serviceType === 'courier' ? t("Цена доставки") : t("Ваша цена")}
                    placeholder={serviceType === 'courier' ? t("Цена доставки") : t("Ваша цена")}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="numeric"
                    value={price}
                    onChangeText={(text) => setPrice(text.replace(/\D/g, ''))}
                  />
                  <Text style={styles.currencyIcon}>₸</Text>
                </View>
                {serviceType === 'taxi' ? (
                  <TouchableOpacity
                    hitSlop={3}
                    style={styles.stepperBtn}
                    onPress={() => adjustPrice(PRICE_STEP)}
                    accessibilityRole="button"
                    accessibilityLabel={t("Увеличить цену на {0} тенге", [PRICE_STEP])}
                  >
                    <Ionicons name="add" size={19} color={colors.text} style={styles.stepperText} />
                  </TouchableOpacity>
                ) : null}
              </View>

              {rideQuote ? (
                <Text style={styles.priceHint}>
                  {rideQuote.isRoughEstimate
                    ? t("Примерно {0} ₸", [rideQuote.suggestedPrice])
                    : t("Обычная цена {0} ₸ · {1} км", [rideQuote.suggestedPrice, rideQuote.distanceKm])}
                </Text>
              ) : null}
            </View>

            {serviceType === 'taxi' && promoLine ? (
              <View
                style={[styles.promoCard, promoLine.free && styles.promoCardFree]}
                accessible
                accessibilityLabel={`${promoLine.title}. ${promoLine.body}`}
              >
                <Ionicons
                  name={promoLine.free ? 'gift' : 'gift-outline'}
                  size={20}
                  color={promoLine.free ? colors.successText : colors.textSecondary}
                />
                <View style={styles.promoTextBox}>
                  <Text style={[styles.promoTitle, promoLine.free && styles.promoTitleFree]}>
                    {promoLine.title}
                  </Text>
                  <Text style={styles.promoBody}>{promoLine.body}</Text>
                </View>
              </View>
            ) : null}

            <TouchableOpacity style={styles.finalBtn} onPress={onOrder} disabled={loading}>
              {loading ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <Text style={styles.finalBtnText}>
                  {serviceType === 'courier' ? t("Подтвердить доставку") : t("Подтвердить поездку")}
                </Text>
              )}
            </TouchableOpacity>
          </BottomSheetScrollView>
        </BottomSheet>
      </View>

      <Modal visible={isCommentModalVisible} transparent animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{t("Комментарий водителю")}</Text>
            <TextInput
              style={styles.modalInput}
              placeholder={t("Например: черный забор, подъезд 3")}
              placeholderTextColor={colors.textTertiary}
              value={tempComment}
              onChangeText={setTempComment}
              multiline
              autoFocus
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setCommentModalVisible(false)}>
                <Text style={styles.modalBtnCancelText}>{t("Отмена")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtnSave} onPress={handleSaveComment}>
                <Text style={styles.modalBtnSaveText}>{t("Сохранить")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
};

const styles = themed(() => StyleSheet.create({
  fullOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 600,
    pointerEvents: 'box-none',
  },
  sheetBackground: {
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
  },
  handle: {
    backgroundColor: colors.surfaceRaised,
    width: 42,
  },
  sheetContent: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  addressBox: { paddingBottom: 4 },
  routeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 0 },
  routeLabel: { color: colors.textTertiary, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  addressContainer: { flex: 1 },
  pickupDot: { width: 8, height: 8, backgroundColor: colors.info, borderRadius: 4, marginRight: 15 },
  destinationSquare: { width: 8, height: 8, backgroundColor: colors.text, borderRadius: 1, marginRight: 15 },
  addressText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  precisionBadge: {
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  precisionBadgeText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  commentText: { color: colors.textTertiary, fontSize: 11, marginTop: 3 },
  stopRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  stopsText: { color: colors.textTertiary, fontSize: 11, flex: 1 },
  stopRemoveBtn: { paddingHorizontal: 6 },
  stopRemoveText: { color: colors.textTertiary, fontSize: 12, fontWeight: '800' },
  actionBtnDisabled: { opacity: 0.4 },
  sideActionBtn: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    minWidth: 72,
    minHeight: 40,
    borderRadius: 14,
    marginLeft: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  sideActionText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  plusBtn: { minWidth: 40, width: 40 },
  plusText: { color: colors.text, fontSize: 20, fontWeight: '700' },
  stepperBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: { color: colors.text, fontSize: 19, fontWeight: '800' },
  priceHint: {
    textAlign: 'center',
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 2,
  },
  promoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  promoCardFree: {
    backgroundColor: colors.successSurface,
    borderColor: colors.successBorder,
  },
  promoTextBox: { flex: 1 },
  promoTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  promoTitleFree: { color: colors.successText },
  promoBody: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.surfaceRaised, marginHorizontal: 10 },
  courierFields: { marginTop: 14, gap: 10 },
  courierRow: { flexDirection: 'row', gap: 10 },
  courierInput: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 15,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  courierInputHalf: { flex: 1 },
  priceCard: {
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  amount: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  currencyIcon: { color: colors.text, fontSize: 22 },
  priceInput: { flexShrink: 1, minWidth: 42, paddingHorizontal: 0, color: colors.text, fontSize: 26, fontWeight: '500', textAlign: 'center', paddingVertical: 0, minHeight: 48 },
  finalBtn: {
    backgroundColor: colors.surfaceInverse,
    minHeight: 54,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 12,
  },
  finalBtnText: { color: colors.textInverse, fontSize: 16, fontWeight: '900' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: colors.surface,
    width: '100%',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 15 },
  modalInput: {
    backgroundColor: colors.bg,
    color: colors.text,
    borderRadius: 12,
    padding: 15,
    fontSize: 16,
    minHeight: 80,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
  },
  modalButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  modalBtnCancel: { paddingVertical: 10, paddingHorizontal: 15, borderRadius: 10 },
  modalBtnCancelText: { color: colors.textTertiary, fontSize: 16, fontWeight: '600' },
  modalBtnSave: { backgroundColor: colors.infoStrong, paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10 },
  modalBtnSaveText: { color: colors.white, fontSize: 16, fontWeight: '600' },
}));
