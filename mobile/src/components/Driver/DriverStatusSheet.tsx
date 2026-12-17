import sedan from '../../../assets/sedan.png';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../../theme/Typography';
import {
  View,
  StyleSheet,
  PanResponder,
  Pressable,
  Animated,
  LayoutChangeEvent,
  Image,
  useWindowDimensions,
} from 'react-native';
import { TouchableOpacity } from '../Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Avatar, RoundIcon } from '../Sheet/SheetParts';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

interface DriverStatusSheetProps {
  isOnline: boolean;
  currentRideId: string | null;
  currentRide?: any;
  profile: any;
  onSwitchMode: (mode: 'TAXI' | 'COURIER') => void;
  onToggleOnline?: (next: boolean) => void;
  /** No car on file yet: the main button leads to adding one instead. */
  needsCar?: boolean;
  onOpenIntercity?: () => void;
  onOpenFoodDeliveries?: () => void;
  onOpenToday?: () => void;
  /** Reports the sheet height so the map can keep its controls clear of it. */
  onHeightChange?: (height: number) => void;
  currentCourierOrder?: any;
  availableCourierOrders?: any[];
  onAcceptCourierOrder?: (orderId: string) => void;
  onRideStatusChange?: (status: string) => void;
  onCompleteRide?: () => void;
  onCancelRide?: () => void;
  onOpenRideChat?: () => void;
  onCallPassenger?: () => void;
  onCourierStatusChange?: (status: string) => void;
  onShowDriverNotice?: (title: string, message: string) => void;
  metrics?: {
    todayEarnings?: number;
    dailyBuckets?: Array<{ date: string; label: string; earnings: number }>;
    completedTaxiRides?: number;
    completedCourierDeliveries?: number;
    rating?: number;
    balance?: number;
  } | null;
}

export const DriverStatusSheet: React.FC<DriverStatusSheetProps> = ({
  isOnline,
  currentRideId: _currentRideId,
  currentRide,
  profile,
  onSwitchMode,
  onToggleOnline,
  needsCar = false,
  onOpenIntercity,
  onOpenFoodDeliveries,
  onOpenToday,
  onHeightChange,
  currentCourierOrder,
  availableCourierOrders = [],
  onAcceptCourierOrder,
  onRideStatusChange,
  onCompleteRide,
  onCancelRide,
  onOpenRideChat,
  onCallPassenger,
  onCourierStatusChange,
  onShowDriverNotice,
  metrics,
}) => {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [isStatsExpanded, setIsStatsExpanded] = useState(false);
  const [isActiveExpanded, setIsActiveExpanded] = useState(false);
  // The sheet used to render six blocks at once and ate two thirds of the map.
  // Collapsed is the resting state: what a driver reads before a shift is the
  // mode, the day's take and the button, and everything else is one drag away.
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [collapsedHeight, setCollapsedHeight] = useState(0);
  const [expandedHeight, setExpandedHeight] = useState(0);

  // 0 collapsed, 1 expanded. Driven straight from the finger while dragging so
  // the panel tracks the hand instead of jumping between two states, then
  // sprung to whichever end it was released nearest.
  const progress = useRef(new Animated.Value(0)).current;
  const progressValue = useRef(0);
  const dragOrigin = useRef(0);

  // The parent turns the reported height into state that repositions the map
  // controls, so forwarding it from onLayout re-rendered the whole map screen
  // once per animated frame. Latch it instead and report only at rest.
  const measuredHeight = useRef(0);
  const settling = useRef(false);

  const travel = Math.max(1, expandedHeight - collapsedHeight);

  const reportHeight = useCallback(
    (expand: boolean) => {
      // Transforms do not touch layout, so the measured box is always the
      // expanded one; what actually covers the map is that minus the slide.
      const visible = measuredHeight.current - (expand ? 0 : travel);
      if (visible > 0) {
        onHeightChange?.(visible);
      }
    },
    [onHeightChange, travel],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      measuredHeight.current = event.nativeEvent.layout.height;
      if (!settling.current) {
        reportHeight(isSheetExpanded);
      }
    },
    [isSheetExpanded, reportHeight],
  );

  useEffect(() => {
    if (!settling.current) {
      reportHeight(isSheetExpanded);
    }
  }, [isSheetExpanded, reportHeight]);

  const settle = useCallback(
    (expand: boolean) => {
      setIsSheetExpanded(expand);
      settling.current = true;
      progressValue.current = expand ? 1 : 0;
      Animated.spring(progress, {
        toValue: expand ? 1 : 0,
        useNativeDriver: true,
        friction: 9,
        tension: 60,
      }).start(({ finished }) => {
        // An interrupted spring means a new gesture already owns the sheet;
        // that gesture clears the flag when its own spring lands.
        if (!finished) return;
        settling.current = false;
        reportHeight(expand);
      });
    },
    [progress, reportHeight],
  );

  const dragResponder = useMemo(
    () =>
      PanResponder.create({
        // Capture phase, not the bubbling one: every card and tab in the sheet
        // is a Touchable and wins the touch first, so a bubbling check only got
        // the drag once they let go — which is why it took several tries. A tap
        // has no vertical travel, so their presses still get through.
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dy) > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          settling.current = true;
          progress.stopAnimation();
          dragOrigin.current = progressValue.current;
        },
        onPanResponderMove: (_event, gesture) => {
          const next = Math.min(1, Math.max(0, dragOrigin.current - gesture.dy / travel));
          progressValue.current = next;
          progress.setValue(next);
        },
        onPanResponderRelease: (_event, gesture) => {
          // A flick decides on its own; a slow drag goes wherever it ended up.
          if (gesture.vy < -0.4) {
            settle(true);
          } else if (gesture.vy > 0.4) {
            settle(false);
          } else {
            settle(progressValue.current > 0.5);
          }
        },
      }),
    [progress, settle, travel],
  );

  const measured = collapsedHeight > 0 && expandedHeight > 0;
  // Collapsing slides the whole sheet down by the height the extra content
  // takes and slides the footer back up by the same amount, so the footer holds
  // still while the gap above it closes. Animating height instead meant a
  // layout pass every frame on the JS driver; these are transforms, so the
  // native driver runs the whole gesture without waking JavaScript.
  const sheetShift = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [travel, 0],
  });
  const footerShift = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-travel, 0],
  });
  const collapsedOpacity = progress.interpolate({
    inputRange: [0, 0.45],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const expandedOpacity = progress.interpolate({
    inputRange: [0.55, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const maxEarnings = Math.max(
    ...(metrics?.dailyBuckets?.map((bucket) => bucket.earnings) ?? [0]),
    1,
  );

  // Fold the card away when a new order lands, not on every update of the one
  // already in hand: `currentRide` is a fresh object after each socket
  // refresh, so keying the effect on it collapsed the card on every status
  // change and the driver had to reopen it to reach the next button.
  const activeOrderId = currentRide?.id ?? currentCourierOrder?.id ?? null;

  // The order card follows the finger like the shift sheet: the details sit
  // under the main button, and collapsing slides them below the screen edge.
  // 0 collapsed, 1 expanded.
  const activeProgress = useRef(new Animated.Value(0)).current;
  const activeProgressValue = useRef(0);
  const activeDragOrigin = useRef(0);
  const [detailsHeight, setDetailsHeight] = useState(0);
  const activeMeasuredHeight = useRef(0);
  const activeTravel = Math.max(1, detailsHeight);

  const reportActiveHeight = useCallback(
    (expand: boolean) => {
      const visible = activeMeasuredHeight.current - (expand ? 0 : detailsHeight);
      if (visible > 0) {
        onHeightChange?.(visible);
      }
    },
    [detailsHeight, onHeightChange],
  );

  const settleActive = useCallback(
    (expand: boolean) => {
      setIsActiveExpanded(expand);
      activeProgressValue.current = expand ? 1 : 0;
      Animated.spring(activeProgress, {
        toValue: expand ? 1 : 0,
        useNativeDriver: true,
        damping: 22,
        stiffness: 240,
        mass: 1,
      }).start(({ finished }) => {
        if (finished) {
          reportActiveHeight(expand);
        }
      });
    },
    [activeProgress, reportActiveHeight],
  );

  const activeDragResponder = useMemo(
    () =>
      PanResponder.create({
        // Capture so the buttons inside don't swallow a drag that starts on
        // them; a tap has no vertical travel and still reaches them.
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dy) > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          activeProgress.stopAnimation();
          activeDragOrigin.current = activeProgressValue.current;
        },
        onPanResponderMove: (_event, gesture) => {
          const next = Math.min(1, Math.max(0, activeDragOrigin.current - gesture.dy / activeTravel));
          activeProgressValue.current = next;
          activeProgress.setValue(next);
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.vy < -0.4) {
            settleActive(true);
          } else if (gesture.vy > 0.4) {
            settleActive(false);
          } else {
            settleActive(activeProgressValue.current > 0.5);
          }
        },
      }),
    [activeProgress, activeTravel, settleActive],
  );

  useEffect(() => {
    if (activeOrderId) {
      setIsActiveExpanded(false);
      activeProgressValue.current = 0;
      activeProgress.setValue(0);
    }
  }, [activeOrderId, activeProgress]);

  if (currentRide || currentCourierOrder) {
    const rideStatus = currentRide?.status;
    const courierStatus = currentCourierOrder?.status;
    const compactActions = currentRide
      ? buildRideActions({
          rideStatus,
          onRideStatusChange,
          onCompleteRide,
          onCancelRide,
          onOpenRideChat,
          onCallPassenger,
          onShowDriverNotice,
          hasPassengerPhone: !!currentRide?.passenger?.user?.phone,
        })
      : buildCourierActions({
          courierStatus,
          onCourierStatusChange,
        });
    const iconActions = compactActions.filter((action) => action.placement === 'icon');
    const primaryAction = compactActions.find((action) => action.placement === 'primary');
    const cancelAction = compactActions.find((action) => action.placement === 'cancel');

    // The headline is where the driver is heading right now, and the line
    // above it says what that step is, so a glance from the road is enough.
    const carrying = rideStatus === 'IN_PROGRESS'
      || courierStatus === 'TO_RECIPIENT'
      || courierStatus === 'DELIVERING';
    const stepLabel = currentRide
      ? rideStatus === 'DRIVER_ARRIVED'
        ? t("Ждёте клиента")
        : carrying
          ? t("Везёте клиента")
          : t("Едете к клиенту")
      : carrying
        ? t("Везёте посылку")
        : t("Заберите посылку");
    const headlineAddress = currentRide
      ? (carrying ? currentRide?.toAddress : currentRide?.fromAddress) || '—'
      : (carrying ? currentCourierOrder?.dropoffAddress : currentCourierOrder?.pickupAddress) || '—';
    const price = Math.round(
      Number(
        currentRide?.finalPrice ??
          currentRide?.estimatedPrice ??
          currentCourierOrder?.estimatedPrice ??
          0,
      ),
    );
    const routePoints: Array<{ label: string; address: string; color: string; landmark?: boolean }> = currentRide
      ? [
          {
            label: t("Откуда"),
            address: currentRide?.fromAddress || '—',
            color: colors.info,
            landmark: currentRide?.pickupLocationPrecision === 'LANDMARK_TEXT',
          },
          ...(currentRide?.stops ?? []).map((stop: any, index: number) => ({
            label: t("Заезд {0}", [index + 1]),
            address: stop.address,
            color: colors.foodStrong,
          })),
          {
            label: t("Куда"),
            address: currentRide?.toAddress || '—',
            color: colors.text,
            landmark: currentRide?.dropoffLocationPrecision === 'LANDMARK_TEXT',
          },
        ]
      : [
          { label: t("Забрать"), address: currentCourierOrder?.pickupAddress || '—', color: colors.info },
          { label: t("Отвезти"), address: currentCourierOrder?.dropoffAddress || '—', color: colors.text },
        ];

    const activeShift = activeProgress.interpolate({
      inputRange: [0, 1],
      outputRange: [detailsHeight, 0],
    });
    const detailsOpacity = activeProgress.interpolate({
      inputRange: [0.2, 1],
      outputRange: [0, 1],
      extrapolate: 'clamp',
    });

    return (
      <Animated.View
        style={[
          styles.container,
          detailsHeight > 0 ? { transform: [{ translateY: activeShift }] } : null,
        ]}
        onLayout={(event) => {
          activeMeasuredHeight.current = event.nativeEvent.layout.height;
          reportActiveHeight(isActiveExpanded);
        }}
      >
        <View
          style={[styles.activeSheet, { paddingBottom: insets.bottom + 16 }]}
          {...activeDragResponder.panHandlers}
        >
          <View
            style={styles.grabArea}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={t("Заказ")}
            accessibilityHint={t("Проведите вверх, чтобы увидеть маршрут, вниз — чтобы свернуть")}
            accessibilityValue={{ text: isActiveExpanded ? t("Развёрнут") : t("Свёрнут") }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(event) => settleActive(event.nativeEvent.actionName === 'increment')}
          >
            <View style={styles.grabHandle} />
          </View>

          <View style={styles.activeHeader}>
            <View style={styles.activeHeaderMain}>
              <Text style={styles.activeStep}>{stepLabel}</Text>
              <Text style={styles.activeAddress} numberOfLines={2}>
                {headlineAddress}
              </Text>
            </View>
            <Text
              style={[styles.activePrice, currentCourierOrder && styles.activeSummaryPriceCourier]}
            >
              {price} ₸
            </Text>
          </View>

          {primaryAction ? (
            <TouchableOpacity
              style={[
                styles.activePrimary,
                primaryAction.tone === 'success' && styles.activePrimarySuccess,
              ]}
              onPress={primaryAction.onPress}
              accessibilityRole="button"
            >
              <Ionicons
                name={primaryAction.icon}
                size={22}
                color={primaryAction.tone === 'success' ? colors.onSuccess : colors.onAccent}
                style={styles.bottomPrimaryIcon}
              />
              <Text
                style={[
                  styles.activePrimaryText,
                  primaryAction.tone === 'success' && styles.bottomPrimaryFullTextSuccess,
                ]}
              >
                {primaryAction.label}
              </Text>
            </TouchableOpacity>
          ) : null}

          <Animated.View
            style={[styles.activeDetails, { opacity: detailsOpacity }]}
            pointerEvents={isActiveExpanded ? 'auto' : 'none'}
            onLayout={(event) => setDetailsHeight(event.nativeEvent.layout.height)}
          >
            <View style={styles.activeRoute}>
              {routePoints.map((point, index) => (
                <View key={`${point.label}-${index}`} style={styles.activeRoutePoint}>
                  <View style={styles.activeRouteRail}>
                    <View style={[styles.dot, { backgroundColor: point.color, marginRight: 0 }]} />
                    {index < routePoints.length - 1 ? <View style={styles.activeRouteLine} /> : null}
                  </View>
                  <View style={styles.routeTextWrap}>
                    <Text style={styles.activeRouteLabel}>{point.label}</Text>
                    <Text style={styles.activeRouteAddress}>{point.address}</Text>
                    {point.landmark ? (
                      <View style={styles.precisionBadge}>
                        <Text style={styles.precisionBadgeText}>{t("Ориентир")}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              ))}
              {currentCourierOrder?.itemDescription ? (
                <Text style={styles.courierMiniMeta}>{currentCourierOrder.itemDescription}</Text>
              ) : null}
            </View>

            {currentRide && iconActions.length > 0 ? (
              <View style={styles.personRow}>
                <Avatar name={currentRide?.passenger?.fullName} size={44} />
                <View style={styles.personText}>
                  <Text style={styles.personName} numberOfLines={1}>
                    {currentRide?.passenger?.fullName || t("Пассажир")}
                  </Text>
                  <Text style={styles.personSub} numberOfLines={1}>
                    {currentRide?.paymentMethod === 'CARD' ? t("Переводом") : t("Наличными")}
                  </Text>
                </View>
                {iconActions.map((action) => (
                  <TouchableOpacity
                    key={action.label}
                    onPress={action.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                  >
                    <RoundIcon
                      name={action.icon}
                      accent={action.icon.startsWith('call')}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            ) : iconActions.length > 0 ? (
              <View style={styles.activeContactRow}>
                {iconActions.map((action) => (
                  <TouchableOpacity
                    key={action.label}
                    style={styles.activeContactBtn}
                    onPress={action.onPress}
                    accessibilityRole="button"
                  >
                    <Ionicons name={action.icon} size={20} color={colors.text} />
                    <Text style={styles.activeContactText}>{action.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {cancelAction ? (
              <TouchableOpacity
                style={styles.activeCancel}
                onPress={cancelAction.onPress}
                accessibilityRole="button"
              >
                <Text style={styles.bottomHalfActionCancelText}>{cancelAction.label}</Text>
              </TouchableOpacity>
            ) : null}
          </Animated.View>
        </View>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      style={[styles.container, measured ? { transform: [{ translateY: sheetShift }] } : null]}
      onLayout={handleLayout}
    >
      <View
        style={[styles.workspace, { paddingBottom: insets.bottom + 20 }]}
        {...dragResponder.panHandlers}
      >
        <View
          style={styles.grabArea}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t("Панель водителя")}
          accessibilityHint={t("Проведите вверх, чтобы развернуть, вниз — чтобы свернуть")}
          accessibilityValue={{ text: isSheetExpanded ? t("Развёрнута") : t("Свёрнута") }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) => settle(event.nativeEvent.actionName === 'increment')}
        >
          <View style={styles.grabHandle} />
        </View>

        {screenHeight >= 740 && profile?.driverMode === 'TAXI' && (
          <View style={styles.shiftHeader}>
            <View style={styles.shiftTitle}>
              <Text style={styles.shiftName}>{isOnline ? t("На линии") : t("Офлайн")}</Text>
              {profile.car && (
                <Text style={styles.summaryLabel} numberOfLines={1}>
                  {[profile.car.make, profile.car.model].filter(Boolean).join(' ')}
                </Text>
              )}
            </View>
            <Image accessible={false} resizeMode="contain" source={sedan} style={styles.sedan} />
          </View>
        )}
        {(profile?.driverMode !== 'TAXI' || profile.supportsCourier || profile.supportsIntercity) && (
          <View style={styles.modeTabs}>
            <Pressable
              style={({ pressed }) => [
                styles.modeTab,
                profile?.driverMode === 'TAXI' && styles.modeTabActive,
                pressed && styles.modeTabPressed,
              ]}
              onPress={() => onSwitchMode('TAXI')}
              disabled={profile?.driverMode === 'TAXI'}
              accessibilityRole="tab"
              accessibilityState={{ selected: profile?.driverMode === 'TAXI' }}
            >
              <Ionicons name="car-outline" size={22} color={profile?.driverMode === 'TAXI' ? colors.onAccent : colors.sheetTextSecondary} />
              <Text
                style={[
                  styles.modeTabText,
                  profile?.driverMode === 'TAXI' && styles.modeTabTextActive,
                ]}
              >
                {t("Такси")}</Text>
            </Pressable>
            {profile?.supportsCourier ? (
              <Pressable
                style={({ pressed }) => [
                  styles.modeTab,
                  profile?.driverMode === 'COURIER' && styles.modeTabActiveCourier,
                  pressed && styles.modeTabPressed,
                ]}
                onPress={() => onSwitchMode('COURIER')}
                disabled={profile?.driverMode === 'COURIER'}
                accessibilityRole="tab"
                accessibilityState={{ selected: profile?.driverMode === 'COURIER' }}
              >
                <Ionicons name="cube-outline" size={22} color={profile?.driverMode === 'COURIER' ? colors.onAccent : colors.sheetTextSecondary} />
                <Text
                  style={[
                    styles.modeTabText,
                    profile?.driverMode === 'COURIER' && styles.modeTabTextActive,
                  ]}
                >
                  {t("Курьер")}</Text>
              </Pressable>
            ) : null}
            {profile?.supportsIntercity ? (
              <Pressable
                style={({ pressed }) => [
                  styles.modeTab,
                  profile?.driverMode === 'INTERCITY' && styles.modeTabActiveIntercity,
                  pressed && styles.modeTabPressed,
                ]}
                onPress={onOpenIntercity}
                accessibilityRole="tab"
                accessibilityState={{ selected: profile?.driverMode === 'INTERCITY' }}
              >
                <MaterialCommunityIcons name="road-variant" size={22} color={profile?.driverMode === 'INTERCITY' ? colors.onAccent : colors.sheetTextSecondary} />
                <Text
                  style={[
                    styles.modeTabText,
                    profile?.driverMode === 'INTERCITY' && styles.modeTabTextActive,
                  ]}
                >
                  {t("Межгород")}</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        <View style={[styles.expandArea, measured ? { height: expandedHeight } : null]}>
          <Animated.View
            style={[styles.expandLayer, { opacity: expandedOpacity }]}
            pointerEvents={isSheetExpanded ? 'auto' : 'none'}
            // Collapsed, this layer is invisible; keep screen readers out too.
            accessibilityElementsHidden={!isSheetExpanded}
            importantForAccessibility={isSheetExpanded ? 'auto' : 'no-hide-descendants'}
            onLayout={(event) => setExpandedHeight(event.nativeEvent.layout.height)}
          >
            <TouchableOpacity
              style={styles.sectionLink}
              onPress={onOpenFoodDeliveries}
              accessibilityRole="button"
              accessibilityLabel={t("Доставка еды")}
            >
              <Ionicons name="restaurant-outline" size={22} color={colors.foodText} />
              <Text style={[styles.sectionLinkText, styles.flexText]}>{t("Доставка еды")}</Text>
              <Ionicons name="chevron-forward" size={22} color={colors.textTertiary} style={styles.sectionLinkChevron} />
            </TouchableOpacity>
              <View style={styles.infoCardCompact}>
                <TouchableOpacity
                  style={styles.infoHeaderRow}
                  onPress={() => setIsStatsExpanded((prev) => !prev)}
                  activeOpacity={0.85}
                >
                  <View style={styles.infoHeader}>
                    <Text style={styles.infoTitle}>{t("7 дней")}</Text>
                    {!isStatsExpanded ? (
                      <Text style={styles.infoSummary}>{t("Сегодня {0} ₸", [Math.round(Number(metrics?.todayEarnings ?? 0))])}</Text>
                    ) : null}
                  </View>
                  <Text style={styles.infoChevron}>{isStatsExpanded ? '⌃' : '⌄'}</Text>
                </TouchableOpacity>
                {isStatsExpanded ? (
                  <View style={styles.chartRow}>
                    {(metrics?.dailyBuckets ?? []).map((bucket) => (
                      <View key={bucket.date} style={styles.chartItem}>
                        <View style={styles.chartTrack}>
                          <View
                            style={[
                              styles.chartBar,
                              {
                                height: `${Math.max(8, Math.round((bucket.earnings / maxEarnings) * 100))}%`,
                                backgroundColor: colors.accent,
                              },
                            ]}
                          />
                        </View>
                        <Text style={styles.chartValue}>{Math.round(bucket.earnings)}</Text>
                        <Text style={styles.chartLabel}>{bucket.label}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>

              <View style={styles.metricsCard}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>{t("Баланс")}</Text>
                  <Text style={styles.metricValueWhite}>
                    {Math.round(Number(metrics?.balance ?? profile?.balance ?? 0)).toLocaleString('ru-RU')} ₸
                  </Text>
                </View>

                <View style={styles.verticalDivider} />

                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>{t("Завершено")}</Text>
                  <Text style={styles.metricValueWhite}>
                    {(metrics?.completedTaxiRides ?? 0) + (metrics?.completedCourierDeliveries ?? 0)}
                  </Text>
                </View>

                <View style={styles.verticalDivider} />

                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>{t("Рейтинг")}</Text>
                  <Text style={styles.metricValueYellow}>
                    {Number(metrics?.rating ?? profile?.rating ?? 5).toFixed(1)} ★
                  </Text>
                </View>
              </View>
          </Animated.View>

          <Animated.View
            style={{ opacity: collapsedOpacity }}
            pointerEvents={isSheetExpanded ? 'none' : 'auto'}
            onLayout={(event) => setCollapsedHeight(event.nativeEvent.layout.height)}
          >
              <View style={styles.summaryRow}>
                <TouchableOpacity style={styles.summaryCell} onPress={onOpenToday}>
                  <Text style={styles.summaryLabel}>{t("Сегодня")}</Text>
                  <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                    {Math.round(Number(metrics?.todayEarnings ?? 0)).toLocaleString('ru-RU')} ₸
                  </Text>
                </TouchableOpacity>

                <View style={styles.summaryDividerVertical} />

                <View style={styles.summaryCell}>
                  <Text style={styles.summaryLabel}>{t("Баланс")}</Text>
                  <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                    {Math.round(Number(metrics?.balance ?? profile?.balance ?? 0)).toLocaleString('ru-RU')} ₸
                  </Text>
                </View>

                <View style={styles.summaryDividerVertical} />

                <View style={styles.summaryCell}>
                  <Text style={styles.summaryLabel}>{t("Рейтинг")}</Text>
                  <Text style={[styles.summaryValue, styles.summaryRating]}>
                    {Number(metrics?.rating ?? profile?.rating ?? 5).toFixed(1)} ★
                  </Text>
                </View>
              </View>
          </Animated.View>
        </View>

        <Animated.View
          style={measured ? { transform: [{ translateY: footerShift }] } : null}
        >
          {isOnline && profile?.driverMode === 'COURIER' && availableCourierOrders.length > 0 ? (
            <View style={styles.offerBlockCompact}>
              {availableCourierOrders.slice(0, 2).map((order) => (
                <TouchableOpacity
                  key={order.id}
                  style={styles.offerCard}
                  onPress={() => onAcceptCourierOrder?.(order.id)}
                >
                  <Text style={styles.offerRoute}>{order.pickupAddress}</Text>
                  <Text style={styles.offerMeta}>
                    {order.dropoffAddress} • {Math.round(Number(order.estimatedPrice || 0))} ₸
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.goButton, isOnline ? styles.goButtonOnline : styles.goButtonOffline]}
            onPress={() => onToggleOnline?.(!isOnline)}
            activeOpacity={0.9}
          >
            <Text style={[styles.goButtonText, isOnline && styles.goButtonTextOnline]}>
              {isOnline ? t("Завершить смену") : needsCar ? t("Добавить машину") : t("Выйти на линию")}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Animated.View>
  );
};

const styles = themed(() => StyleSheet.create({
  container: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 100 },
  workspace: {
    backgroundColor: colors.sheet,
    padding: 16,
    paddingBottom: 24,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.sheetEdge,
    shadowColor: colors.shadow,
    shadowOpacity: 0.26,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -6 },
    elevation: 18,
  },
  expandArea: { overflow: 'hidden' },
  expandLayer: { position: 'absolute', top: 0, left: 0, right: 0 },
  activeSheet: {
    backgroundColor: colors.sheet,
    paddingHorizontal: 20,
    paddingTop: 16,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.sheetEdge,
    shadowColor: colors.shadow,
    shadowOpacity: 0.26,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -6 },
    elevation: 18,
  },
  activeHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  activeHeaderMain: {
    flex: 1,
  },
  activeStep: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    marginBottom: 6,
  },
  activeAddress: {
    color: colors.textMuted,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
  },
  activePrice: {
    color: colors.infoText,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '900',
    marginTop: 0,
    fontVariant: ['tabular-nums'],
  },
  activePrimary: {
    marginTop: 18,
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: colors.accent,
    paddingHorizontal: 18,
  },
  activePrimarySuccess: {
    backgroundColor: colors.success,
  },
  activePrimaryText: {
    color: colors.onAccent,
    fontSize: 19,
    fontWeight: '900',
  },
  activeDetails: {
    paddingTop: 22,
  },
  activeRoute: {
    marginBottom: 12,
    paddingTop: 14,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  personText: { flex: 1, minWidth: 0 },
  personName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  personSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  flexText: { flex: 1, marginLeft: 12 },
  summaryRating: { color: colors.text },
  activeRoutePoint: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  activeRouteRail: {
    width: 22,
    alignItems: 'center',
    paddingTop: 6,
    marginRight: 12,
  },
  activeRouteLine: {
    flex: 1,
    width: 2,
    marginVertical: 4,
    borderRadius: 1,
    backgroundColor: colors.sheetGrabber,
  },
  activeRouteLabel: {
    color: colors.sheetTextSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  activeRouteAddress: {
    color: colors.text,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600',
    paddingBottom: 14,
  },
  activeContactRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  activeContactBtn: {
    flex: 1,
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  activeContactText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  activeCancel: {
    marginTop: 12,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  grabArea: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingTop: 2,
    paddingBottom: 12,
    marginTop: -6,
  },
  grabHandle: {
    width: 42,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.sheetGrabber,
  },
  shiftHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  shiftTitle: { flex: 1, gap: 3 },
  shiftName: { fontSize: 23, fontWeight: '700', color: colors.text },
  sedan: { width: 138, height: 55 },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 18,
    paddingVertical: 12,
  },
  summaryCell: { flex: 1, alignItems: 'center', gap: 4 },
  summaryLabel: {
    color: colors.sheetTextSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  summaryValue: { color: colors.text, fontSize: 19, fontWeight: '500' },
  summaryDividerVertical: { width: 1, alignSelf: 'stretch', backgroundColor: colors.sheetBorder },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 5,
    gap: 4,
    marginBottom: 12,
  },
  modeTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 16,
    paddingVertical: 7,
  },
  // The tabs had only an activeOpacity dip, which reads as nothing on a dark
  // panel; a lifted background makes the press land.
  modeTabPressed: {
    backgroundColor: colors.sheetRaised,
  },
  modeTabActive: {
    backgroundColor: colors.accent,
  },
  modeTabActiveCourier: {
    backgroundColor: colors.food,
  },
  modeTabActiveIntercity: {
    backgroundColor: colors.accent,
  },
  sectionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 12,
  },
  sectionLinkText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  sectionLinkChevron: { color: colors.textTertiary, fontSize: 22, fontWeight: '300' },
  goButton: {
    borderRadius: 20,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  goButtonOffline: {
    backgroundColor: colors.accent,
  },
  goButtonOnline: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  goButtonText: {
    color: colors.onAccent,
    fontSize: 17,
    fontWeight: '900',
  },
  goButtonTextOnline: {
    color: colors.text,
  },
  modeTabText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  modeTabTextActive: {
    color: colors.onAccent,
    fontWeight: '800',
  },

  offerBlockCompact: {
    marginTop: 10,
  },

  infoCardCompact: {
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  infoHeader: {
    flex: 1,
  },
  infoHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  infoTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  infoChevron: {
    color: colors.textSecondary,
    fontSize: 18,
    fontWeight: '800',
    marginLeft: 12,
  },
  infoSummary: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 8,
  },
  chartItem: {
    flex: 1,
    alignItems: 'center',
  },
  chartTrack: {
    width: '100%',
    height: 72,
    borderRadius: 12,
    backgroundColor: colors.sheetRaised,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    marginBottom: 6,
  },
  chartBar: {
    width: '100%',
    borderRadius: 10,
    minHeight: 6,
  },
  chartValue: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 2,
  },
  chartLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: '700',
  },


  metricsCard: {
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    height: 76,
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  offerCard: {
    backgroundColor: colors.sheetCard,
    borderRadius: 20,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  offerRoute: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 4,
  },
  offerMeta: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  metricBox: {
    width: '30%', // Жестко задаем ширину вместо flex: 1
    alignItems: 'center',
    justifyContent: 'center',
  },
  verticalDivider: {
    width: 1,
    height: 36,
    backgroundColor: colors.sheetBorder,
  },
  metricLabel: {
    color: colors.sheetTextSecondary,
    fontSize: 12,
    marginBottom: 4,
    fontWeight: '600',
  },
  metricValueWhite: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  metricValueYellow: {
    color: colors.warning,
    fontSize: 16,
    fontWeight: '800',
  },

  activeSummaryPriceCourier: {
    color: colors.highlight,
  },
  routeTextWrap: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 12 },
  precisionBadge: {
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  precisionBadgeText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  courierMiniMeta: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  bottomHalfActionCancelText: {
    color: colors.dangerTextStrong,
    fontSize: 14,
    fontWeight: '900',
  },
  bottomPrimaryIcon: {
    marginRight: 8,
  },
  bottomPrimaryFullTextSuccess: {
    color: colors.onSuccess,
  },
}));

function buildRideActions({
  rideStatus,
  onRideStatusChange,
  onCompleteRide,
  onCancelRide,
  onOpenRideChat,
  onCallPassenger,
  onShowDriverNotice,
  hasPassengerPhone,
}: {
  rideStatus?: string;
  onRideStatusChange?: (status: string) => void;
  onCompleteRide?: () => void;
  onCancelRide?: () => void;
  onOpenRideChat?: () => void;
  onCallPassenger?: () => void;
  onShowDriverNotice?: (title: string, message: string) => void;
  hasPassengerPhone: boolean;
}) {
  const actions: Array<{
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    tone: 'default' | 'primary' | 'success' | 'danger';
    placement?: 'icon' | 'primary' | 'cancel';
    onPress?: () => void;
  }> = [];

  if (rideStatus === 'ON_THE_WAY' || rideStatus === 'DRIVER_ASSIGNED') {
    actions.push({
      label: t("На месте"),
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => {
        onRideStatusChange?.('DRIVER_ARRIVED');
        onShowDriverNotice?.(t("Вы на месте"), t("Клиент получил уведомление, что вы подъехали."));
      },
    });
  }

  if (rideStatus === 'DRIVER_ARRIVED') {
    actions.push({
      label: t("В путь"),
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => onRideStatusChange?.('IN_PROGRESS'),
    });
  }

  if (rideStatus === 'IN_PROGRESS') {
    actions.push({
      label: t("Завершить"),
      icon: 'checkmark-outline',
      tone: 'success',
      placement: 'primary',
      onPress: onCompleteRide,
    });
  }

  if (hasPassengerPhone) {
    actions.push({
      label: t("Позвонить"),
      icon: 'call-outline',
      tone: 'default',
      placement: 'icon',
      onPress: onCallPassenger,
    });
  }

  actions.push({
    label: t("Написать"),
    icon: 'chatbubble-ellipses-outline',
    tone: 'default',
    placement: 'icon',
    onPress: onOpenRideChat,
  });

  if (
    rideStatus === 'ON_THE_WAY' ||
    rideStatus === 'DRIVER_ASSIGNED' ||
    rideStatus === 'DRIVER_ARRIVED'
  ) {
    actions.push({
      label: t("Отменить заказ"),
      icon: 'close-outline',
      tone: 'danger',
      placement: 'cancel',
      onPress: onCancelRide,
    });
  }

  return actions.filter((action) => !!action.onPress);
}

function buildCourierActions({
  courierStatus,
  onCourierStatusChange,
}: {
  courierStatus?: string;
  onCourierStatusChange?: (status: string) => void;
}) {
  const actions: Array<{
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    tone: 'default' | 'primary' | 'success' | 'danger';
    placement?: 'icon' | 'primary' | 'cancel';
    onPress?: () => void;
  }> = [];

  if (courierStatus === 'TO_PICKUP') {
    actions.push({
      label: t("На месте"),
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => onCourierStatusChange?.('COURIER_ARRIVED'),
    });
  }

  if (courierStatus === 'COURIER_ARRIVED' || courierStatus === 'PICKED_UP') {
    actions.push({
      label: t("К получателю"),
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => onCourierStatusChange?.('TO_RECIPIENT'),
    });
  }

  if (courierStatus === 'TO_RECIPIENT' || courierStatus === 'DELIVERING') {
    actions.push({
      label: t("Доставлено"),
      icon: 'checkmark-outline',
      tone: 'success',
      placement: 'primary',
      onPress: () => onCourierStatusChange?.('DELIVERED'),
    });
  }

  return actions.filter((action) => !!action.onPress);
}
