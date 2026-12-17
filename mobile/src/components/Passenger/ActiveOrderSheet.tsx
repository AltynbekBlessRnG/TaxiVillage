import React, { useEffect, useMemo, useRef } from 'react';
import { Text } from '../../theme/Typography';
import {
  View,
  StyleSheet,
} from 'react-native';
import { TouchableOpacity } from '../Touchable';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { Ionicons } from '@expo/vector-icons';
import { colors, themed } from '../../theme/colors';
import { CarBadge } from '../Car/CarBadge';
import { VerifiedBadge } from '../VerifiedBadge';
import { callPhone } from '../../utils/phoneCall';
import { rideCashback } from '../../utils/ridePromo';
import { t } from '../../i18n';

interface Props {
  activeRide?: any | null;
  activeCourierOrder?: any | null;
  etaSeconds?: number | null;
  rideUnreadCount?: number;
  onOpenRideChat?: () => void;
  onCancel?: () => void;
}

const ACTIVE_CANCELABLE_STATUSES = ['SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'ON_THE_WAY', 'DRIVER_ARRIVED'];

export const ActiveOrderSheet: React.FC<Props> = ({
  activeRide,
  activeCourierOrder,
  etaSeconds,
  rideUnreadCount = 0,
  onOpenRideChat,
  onCancel,
}) => {
  const bottomSheetRef = useRef<BottomSheet>(null);
  const isCourier = !!activeCourierOrder;
  const status = activeRide?.status ?? activeCourierOrder?.status;
  const snapPoints = useMemo(() => {
    if (activeRide) {
      return ['38%', '68%'];
    }
    return ['28%', '48%'];
  }, [activeRide]);

  useEffect(() => {
    requestAnimationFrame(() => {
      bottomSheetRef.current?.snapToIndex(0);
    });
  }, [activeRide, activeCourierOrder]);

  const etaMinutes = etaSeconds ? Math.max(1, Math.round(etaSeconds / 60)) : null;
  const driverName = activeRide?.driver?.fullName || t("Водитель");
  const promo = activeRide && !activeCourierOrder ? rideCashback(activeRide) : null;
  const car = activeRide?.driver?.car;
  const carInfo = [[car?.make, car?.model].filter(Boolean).join(' '), car?.color?.toLowerCase()]
    .filter(Boolean)
    .join(', ');
  const compactActions = Boolean(activeRide?.driver?.user?.phone && onOpenRideChat);
  const plate = activeRide?.driver?.car?.plateNumber || '—';

  return (
    <View style={styles.fullOverlay} pointerEvents="box-none">
      <BottomSheet
        ref={bottomSheetRef}
        index={0}
        snapPoints={snapPoints}
        enablePanDownToClose={false}
        enableDynamicSizing={false}
        handleIndicatorStyle={styles.handleIndicator}
        handleStyle={styles.handle}
        backgroundStyle={styles.background}
        style={styles.sheetShadow}
      >
        <BottomSheetScrollView contentContainerStyle={styles.content}>
          <View style={styles.headlineCard}>
            <Text style={styles.headlineText}>
              {isCourier
                ? courierHeadline(status, etaMinutes)
                : rideHeadline(status, etaMinutes, activeRide?.driver?.car)}
            </Text>
          </View>

          {activeRide?.driver ? (
            <View style={styles.driverCard}>
              <CarBadge colorName={activeRide?.driver?.car?.color} size={48} />
              <View style={styles.driverMeta}>
                <Text style={styles.driverName}>{driverName}</Text>
                <Text style={styles.driverCar}>{carInfo || t("Автомобиль в пути")}</Text>
                <VerifiedBadge verified={activeRide.driver.documentsVerified} />
              </View>
              <View style={styles.plateBox}>
                <Text style={styles.plateText}>{plate}</Text>
              </View>
            </View>
          ) : null}

          <View style={styles.bottomBar}>
            <View style={styles.priceBlock}>
              {promo?.isCashback ? (
                <>
                  <Text style={[styles.priceLabel, styles.promoLabel]}>
                    {t("Вернём {0} ₸ на бонусы", [promo.cashback])}
                  </Text>
                  <Text style={styles.priceValue} numberOfLines={1} adjustsFontSizeToFit>{promo.price} ₸</Text>
                </>
              ) : (
                <>
                  <Text style={styles.priceLabel}>{isCourier ? t("Доставка") : t("Поездка")}</Text>
                  <Text style={styles.priceValue} numberOfLines={1} adjustsFontSizeToFit>
                    {Math.round(Number(activeRide?.finalPrice || activeRide?.estimatedPrice || activeCourierOrder?.estimatedPrice || 0))} ₸
                  </Text>
                </>
              )}
            </View>

            <View style={styles.actionRow}>
              {/* People here settle "where are you" with a call; the chat
                  alone made the passenger the only one who couldn't. */}
              {activeRide?.driver?.user?.phone ? (
                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={() => void callPhone(activeRide.driver.user.phone)}
                  accessibilityRole="button"
                  accessibilityLabel={t("Позвонить водителю")}
                >
                  <Ionicons name="call-outline" size={20} color={colors.textInverse} />
                </TouchableOpacity>
              ) : null}
              {activeRide?.driver && onOpenRideChat ? (
                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={onOpenRideChat}
                  accessibilityRole="button"
                  accessibilityLabel={
                    rideUnreadCount > 0
                      ? t("Чат с водителем, непрочитанных: {0}", [rideUnreadCount])
                      : t("Чат с водителем")
                  }
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.textInverse} />
                  {rideUnreadCount > 0 ? (
                    <View style={styles.chatBadge}>
                      <Text style={styles.chatBadgeText}>{rideUnreadCount > 99 ? '99+' : rideUnreadCount}</Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              ) : null}

              {((activeRide && ACTIVE_CANCELABLE_STATUSES.includes(activeRide.status)) ||
                (activeCourierOrder && activeCourierOrder.status !== 'DELIVERED' && activeCourierOrder.status !== 'CANCELED')) && onCancel ? (
                <TouchableOpacity
                  style={[styles.secondaryButton, compactActions && styles.compactCancel]}
                  onPress={onCancel}
                  accessibilityRole="button"
                  accessibilityLabel={isCourier ? t("Отменить доставку") : t("Отменить поездку")}
                >
                  <Ionicons name="close-outline" size={20} color={colors.dangerTextStrong} />
                  {!compactActions && <Text style={styles.secondaryButtonText}>{t("Отменить")}</Text>}
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {activeRide ? (
            <View style={styles.routeCard}>
              <Text style={styles.sectionLabel}>{t("Подача")}</Text>
              <View style={styles.routeRow}>
                <View style={styles.routeDotBlue} />
                <Text style={styles.addressText} numberOfLines={1}>
                  {activeRide.fromAddress}
                </Text>
              </View>
              {(activeRide?.stops ?? []).map((stop: any, index: number) => (
                <View key={`${stop.address}-${index}`} style={styles.routeRow}>
                  <View style={styles.routeDotStop} />
                  <Text style={styles.addressText} numberOfLines={1}>
                    {stop.address}
                  </Text>
                </View>
              ))}
              <View style={styles.routeDivider} />
              <Text style={styles.sectionLabel}>{t("Прибытие")}</Text>
              <View style={styles.routeRow}>
                <View style={styles.routeDestination} />
                <Text style={styles.addressText} numberOfLines={1}>
                  {activeRide.toAddress}
                </Text>
              </View>
            </View>
          ) : activeCourierOrder ? (
            <View style={styles.routeCard}>
              <Text style={styles.sectionLabel}>{t("Забрать")}</Text>
              <View style={styles.routeRow}>
                <View style={styles.routeDotBlue} />
                <Text style={styles.addressText} numberOfLines={1}>
                  {activeCourierOrder.pickupAddress}
                </Text>
              </View>
              <View style={styles.routeDivider} />
              <Text style={styles.sectionLabel}>{t("Доставить")}</Text>
              <View style={styles.routeRow}>
                <View style={styles.routeDestination} />
                <Text style={styles.addressText} numberOfLines={1}>
                  {activeCourierOrder.dropoffAddress}
                </Text>
              </View>
            </View>
          ) : null}

        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
};

function rideHeadline(status: string, etaMinutes: number | null, car?: any) {
  if (status === 'DRIVER_ASSIGNED' || status === 'ON_THE_WAY') {
    // «Белый Toyota Camry» trips over gender; the car's colour is already on
    // the icon and in the card below, so the headline names make and model.
    const carLabel = [car?.make, car?.model].filter(Boolean).join(' ');
    return carLabel
      ? t("{0} будет через ~{1} мин", [carLabel, etaMinutes ?? 3])
      : t("Водитель будет через ~{0} мин", [etaMinutes ?? 3]);
  }
  if (status === 'DRIVER_ARRIVED') {
    return t("Водитель уже на месте");
  }
  if (status === 'IN_PROGRESS') {
    return t("Вы в пути");
  }
  if (status === 'COMPLETED') {
    return t("Поездка завершена");
  }
  if (status === 'CANCELED') {
    return t("Заказ отменён");
  }
  return t("Ищем водителя");
}

function courierHeadline(status: string, etaMinutes: number | null) {
  if (status === 'TO_PICKUP') {
    return t("Через ~{0} мин приедет курьер", [etaMinutes ?? 3]);
  }
  if (status === 'COURIER_ARRIVED') {
    return t("Курьер уже на месте");
  }
  if (status === 'TO_RECIPIENT') {
    return t("Курьер в пути к получателю");
  }
  if (status === 'DELIVERED') {
    return t("Доставка завершена");
  }
  if (status === 'CANCELED') {
    return t("Заказ отменён");
  }
  return t("Ищем курьера");
}

const styles = themed(() => StyleSheet.create({
  fullOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 700,
    pointerEvents: 'box-none',
  },
  sheetShadow: {
    zIndex: 700,
    elevation: 24,
  },
  background: {
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderWidth: 1,
    borderColor: colors.border,
  },
  handle: {
    paddingTop: 10,
  },
  handleIndicator: {
    backgroundColor: colors.surfacePressed,
    width: 42,
    height: 4,
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 26,
    paddingTop: 2,
  },
  headlineCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingVertical: 10,
    marginBottom: 6,
  },
  headlineText: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 26,
  },
  driverCard: {
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    padding: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
  },
  driverMeta: {
    flex: 1,
    marginHorizontal: 10,
  },
  driverName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 2,
  },
  driverCar: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  plateBox: {
    backgroundColor: colors.text,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  plateText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '900',
  },
  routeCard: {
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionLabel: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 8,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  routeDotBlue: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 12,
    backgroundColor: colors.info,
  },
  routeDotStop: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 12,
    backgroundColor: colors.foodStrong,
  },
  routeDestination: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 12,
    backgroundColor: colors.text,
  },
  addressText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  routeDivider: {
    height: 1,
    backgroundColor: colors.surfaceRaised,
    marginVertical: 10,
  },
  bottomBar: {
    marginBottom: 14,
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    rowGap: 10,
  },
  priceBlock: {
    flex: 1,
    minWidth: 80,
    marginRight: 12,
  },
  priceLabel: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 4,
  },
  priceValue: {
    color: colors.infoText,
    fontSize: 24,
    fontWeight: '900',
  },
  promoLabel: { color: colors.successText },
  actionRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconButton: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.surfaceInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 16,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  compactCancel: { width: 52, justifyContent: 'center', paddingHorizontal: 0 },
  secondaryButtonText: {
    color: colors.dangerTextStrong,
    fontSize: 14,
    fontWeight: '800',
    marginLeft: 8,
  },
  chatBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatBadgeText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '900',
  },
}));
