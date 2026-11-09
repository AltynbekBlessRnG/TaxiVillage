import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  PanResponder,
  Pressable,
  Animated,
  LayoutChangeEvent,
} from 'react-native';
import { TouchableOpacity } from '../Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';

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

  useEffect(() => {
    if (activeOrderId) {
      setIsActiveExpanded(false);
    }
  }, [activeOrderId]);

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

    return (
      <View
        style={styles.container}
        onLayout={handleLayout}
      >
        <View style={[styles.workspace, { paddingBottom: insets.bottom + 20 }]}>
          <View style={[styles.activeCard, currentCourierOrder && styles.activeCardCourier]}>
            <View style={styles.handleLineActive} />
            <TouchableOpacity
              style={styles.activeSummaryBar}
              onPress={() => setIsActiveExpanded((prev) => !prev)}
              activeOpacity={0.9}
            >
              <View style={styles.activeSummaryMain}>
                <Text style={styles.activeSummaryTime}>
                  {rideStatus === 'IN_PROGRESS' || courierStatus === 'TO_RECIPIENT'
                    ? 'В пути'
                    : 'Подача'}
                </Text>
                <Text style={styles.activeSummaryAddress} numberOfLines={2}>
                  {currentRide?.fromAddress || currentCourierOrder?.pickupAddress || '-'}
                </Text>
              </View>
              <View style={styles.activeSummarySide}>
                <Text
                  style={[
                    styles.activeSummaryPrice,
                    currentCourierOrder && styles.activeSummaryPriceCourier,
                  ]}
                >
                  {Math.round(
                    Number(
                      currentRide?.finalPrice ??
                        currentRide?.estimatedPrice ??
                        currentCourierOrder?.estimatedPrice ??
                        0,
                    ),
                  )}{' '}
                  ₸
                </Text>
                <Text style={styles.activeSummaryChevron}>{isActiveExpanded ? '⌄' : '⌃'}</Text>
              </View>
            </TouchableOpacity>

            {isActiveExpanded ? (
              <>
                <View style={styles.summaryDivider} />
                <View style={styles.activeExpandedRow}>
                  <View style={styles.activeExpandedMain}>
                    {currentRide ? (
                      <View style={styles.routeCardActive}>
                        <View style={styles.routePointCompact}>
                          <View style={[styles.dot, { backgroundColor: colors.info }]} />
                          <View style={styles.routeTextWrap}>
                            <Text style={styles.routeText}>{currentRide?.fromAddress || '-'}</Text>
                            {currentRide?.pickupLocationPrecision === 'LANDMARK_TEXT' ? (
                              <View style={styles.precisionBadge}>
                                <Text style={styles.precisionBadgeText}>Ориентир</Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                        {(currentRide?.stops ?? []).length > 0 || currentRide?.toAddress ? (
                          <View style={styles.routeArrowWrap}>
                            <Ionicons name="arrow-down" size={16} color={colors.textTertiary} />
                          </View>
                        ) : null}
                        {(currentRide?.stops ?? []).map((stop: any, index: number) => (
                          <React.Fragment key={`${stop.address}-${index}`}>
                            <View style={styles.routePointCompact}>
                              <View style={[styles.dot, { backgroundColor: colors.foodStrong }]} />
                              <Text style={styles.routeText}>{stop.address}</Text>
                            </View>
                            <View style={styles.routeArrowWrap}>
                              <Ionicons name="arrow-down" size={16} color={colors.textTertiary} />
                            </View>
                          </React.Fragment>
                        ))}
                        <View style={styles.routePointCompact}>
                          <View style={[styles.dot, { backgroundColor: colors.danger }]} />
                          <View style={styles.routeTextWrap}>
                            <Text style={styles.routeText}>{currentRide?.toAddress || '-'}</Text>
                            {currentRide?.dropoffLocationPrecision === 'LANDMARK_TEXT' ? (
                              <View style={styles.precisionBadge}>
                                <Text style={styles.precisionBadgeText}>Ориентир</Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    ) : null}

                    {currentCourierOrder ? (
                      <View style={styles.routeCardActive}>
                        <View style={styles.routePointCompact}>
                          <View style={[styles.dot, { backgroundColor: colors.info }]} />
                          <Text style={styles.routeText}>
                            {currentCourierOrder?.pickupAddress || '-'}
                          </Text>
                        </View>
                        <View style={styles.routeArrowWrap}>
                          <Ionicons name="arrow-down" size={16} color={colors.textTertiary} />
                        </View>
                        <View style={styles.routePointCompact}>
                          <View style={[styles.dot, { backgroundColor: colors.danger }]} />
                          <Text style={styles.routeText}>
                            {currentCourierOrder?.dropoffAddress || '-'}
                          </Text>
                        </View>
                        {currentCourierOrder?.itemDescription ? (
                          <Text style={styles.courierMiniMeta}>
                            {currentCourierOrder.itemDescription}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>

                  {iconActions.length > 0 ? (
                    <View style={styles.actionIconColumn}>
                      {iconActions.map((action) => (
                        <TouchableOpacity
                          key={action.label}
                          style={styles.actionIconBtn}
                          onPress={action.onPress}
                          accessibilityRole="button"
                          accessibilityLabel={action.label}
                        >
                          <Ionicons name={action.icon} size={22} color={colors.text} />
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                </View>

                {primaryAction && cancelAction ? (
                  <View style={styles.bottomActionRow}>
                    <TouchableOpacity
                      style={[
                        styles.bottomHalfAction,
                        primaryAction.tone === 'success'
                          ? styles.bottomHalfActionSuccess
                          : styles.bottomHalfActionPrimary,
                      ]}
                      onPress={primaryAction.onPress}
                    >
                      <Ionicons
                        name={primaryAction.icon}
                        size={18}
                        color={primaryAction.tone === 'success' ? colors.onSuccess : colors.onAccent}
                        style={styles.bottomPrimaryIcon}
                      />
                      <Text
                        style={[
                          styles.bottomHalfActionText,
                          primaryAction.tone === 'success' && styles.bottomHalfActionTextSuccess,
                        ]}
                      >
                        {primaryAction.label}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.bottomHalfActionCancel}
                      onPress={cancelAction.onPress}
                    >
                      <Text style={styles.bottomHalfActionCancelText}>{cancelAction.label}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {primaryAction && !cancelAction ? (
                  <TouchableOpacity
                    style={[
                      styles.bottomPrimaryFull,
                      primaryAction.tone === 'success' && styles.bottomPrimaryFullSuccess,
                    ]}
                    onPress={primaryAction.onPress}
                  >
                    <Ionicons
                      name={primaryAction.icon}
                      size={18}
                      color={primaryAction.tone === 'success' ? colors.onSuccess : colors.onAccent}
                      style={styles.bottomPrimaryIcon}
                    />
                    <Text
                      style={[
                        styles.bottomPrimaryFullText,
                        primaryAction.tone === 'success' && styles.bottomPrimaryFullTextSuccess,
                      ]}
                    >
                      {primaryAction.label}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : null}
          </View>
        </View>
      </View>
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
          accessibilityLabel="Панель водителя"
          accessibilityHint="Проведите вверх, чтобы развернуть, вниз — чтобы свернуть"
          accessibilityValue={{ text: isSheetExpanded ? 'Развёрнута' : 'Свёрнута' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) => settle(event.nativeEvent.actionName === 'increment')}
        >
          <View style={styles.grabHandle} />
        </View>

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
            <Text
              style={[
                styles.modeTabText,
                profile?.driverMode === 'TAXI' && styles.modeTabTextActive,
              ]}
            >
              Такси
            </Text>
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
              <Text
                style={[
                  styles.modeTabText,
                  profile?.driverMode === 'COURIER' && styles.modeTabTextActive,
                ]}
              >
                Курьер
              </Text>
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
              <Text
                style={[
                  styles.modeTabText,
                  profile?.driverMode === 'INTERCITY' && styles.modeTabTextActive,
                ]}
              >
                Межгород
              </Text>
            </Pressable>
          ) : null}
        </View>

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
              accessibilityLabel="Доставка еды"
            >
              <Text style={styles.sectionLinkText}>Доставка еды</Text>
              <Ionicons name="chevron-forward" size={22} color={colors.textTertiary} style={styles.sectionLinkChevron} />
            </TouchableOpacity>
              <View style={styles.infoCardCompact}>
                <TouchableOpacity
                  style={styles.infoHeaderRow}
                  onPress={() => setIsStatsExpanded((prev) => !prev)}
                  activeOpacity={0.85}
                >
                  <View style={styles.infoHeader}>
                    <Text style={styles.infoTitle}>7 дней</Text>
                    {!isStatsExpanded ? (
                      <Text style={styles.infoSummary}>
                        Сегодня {Math.round(Number(metrics?.todayEarnings ?? 0))} ₸
                      </Text>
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
                                backgroundColor:
                                  profile?.driverMode === 'COURIER' ? colors.warning : colors.info,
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
                  <Text style={styles.metricLabel}>Баланс</Text>
                  <Text style={styles.metricValueWhite}>
                    {Math.round(Number(metrics?.balance ?? profile?.balance ?? 0))} ₸
                  </Text>
                </View>

                <View style={styles.verticalDivider} />

                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Завершено</Text>
                  <Text style={styles.metricValueWhite}>
                    {(metrics?.completedTaxiRides ?? 0) + (metrics?.completedCourierDeliveries ?? 0)}
                  </Text>
                </View>

                <View style={styles.verticalDivider} />

                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Рейтинг</Text>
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
                  <Text style={styles.summaryLabel}>Сегодня</Text>
                  <Text style={styles.summaryValue}>
                    {Math.round(Number(metrics?.todayEarnings ?? 0))} ₸
                  </Text>
                </TouchableOpacity>

                <View style={styles.summaryDividerVertical} />

                <View style={styles.summaryCell}>
                  <Text style={styles.summaryLabel}>Баланс</Text>
                  <Text style={styles.summaryValue}>
                    {Math.round(Number(metrics?.balance ?? profile?.balance ?? 0))} ₸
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
              {isOnline ? 'Завершить смену' : needsCar ? 'Добавить машину' : 'Выйти на линию'}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 100 },
  workspace: {
    backgroundColor: colors.bg,
    padding: 16,
    paddingBottom: 24,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.borderStrong,
    shadowColor: colors.shadow,
    shadowOpacity: 0.26,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -6 },
    elevation: 18,
  },
  expandArea: { overflow: 'hidden' },
  expandLayer: { position: 'absolute', top: 0, left: 0, right: 0 },
  onlineShell: {
    marginBottom: 0,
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
    backgroundColor: colors.surfacePressed,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingVertical: 12,
  },
  summaryCell: { flex: 1, alignItems: 'center', gap: 4 },
  summaryLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  summaryValue: { color: colors.text, fontSize: 18, fontWeight: '900' },
  summaryDividerVertical: { width: 1, alignSelf: 'stretch', backgroundColor: colors.surfaceRaised },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
    gap: 6,
    marginBottom: 14,
  },
  modeTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 12,
  },
  // The tabs had only an activeOpacity dip, which reads as nothing on a dark
  // panel; a lifted background makes the press land.
  modeTabPressed: {
    backgroundColor: colors.borderStrong,
  },
  modeTabActive: {
    backgroundColor: colors.accentSurface,
    borderWidth: 1,
    borderColor: colors.accentStrong,
  },
  modeTabActiveCourier: {
    backgroundColor: colors.warningSurface,
  },
  modeTabActiveIntercity: {
    backgroundColor: colors.accentSurface,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  sectionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 14,
  },
  sectionLinkText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  sectionLinkChevron: { color: colors.textTertiary, fontSize: 22, fontWeight: '300' },
  goButton: {
    borderRadius: 18,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  goButtonOffline: {
    backgroundColor: colors.success,
  },
  goButtonOnline: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  goButtonText: {
    color: colors.onSuccess,
    fontSize: 17,
    fontWeight: '900',
  },
  goButtonTextOnline: {
    color: colors.text,
  },
  modeTabText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '800',
  },
  modeTabTextActive: {
    color: colors.text,
  },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    justifyContent: 'center',
  },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
  statusText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  waitingPanel: {
    backgroundColor: colors.bg,
  },
  offerBlockCompact: {
    marginTop: 10,
  },

  infoCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoCardCompact: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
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
  infoText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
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
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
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
    textTransform: 'uppercase',
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  cardRight: { flexDirection: 'row', alignItems: 'center' },
  cardValue: { color: colors.text, fontSize: 18, fontWeight: '800' },
  chevron: { color: colors.textTertiary, fontSize: 22, marginLeft: 10, marginTop: -2 },

  metricsCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    height: 76,
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  offerBlock: {
    marginBottom: 14,
  },
  offerTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
  },
  offerCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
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
    backgroundColor: colors.surfaceRaised,
  },
  metricLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    textTransform: 'uppercase',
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

  activeCard: {
    backgroundColor: colors.bg,
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activeCardCourier: { backgroundColor: colors.bg, borderColor: colors.border },
  handleLineActive: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.surfacePressed,
    marginBottom: 12,
  },
  activeSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  activeSummaryMain: {
    flex: 1,
    marginRight: 12,
  },
  activeSummaryTime: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  activeSummaryAddress: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  activeSummarySide: {
    alignItems: 'flex-end',
  },
  activeSummaryPrice: {
    color: colors.infoText,
    fontSize: 20,
    fontWeight: '900',
  },
  activeSummaryPriceCourier: {
    color: colors.highlight,
  },
  activeSummaryChevron: {
    color: colors.textTertiary,
    fontSize: 18,
    fontWeight: '900',
    marginTop: 4,
  },
  routeCardActive: {
    paddingTop: 2,
  },
  summaryDivider: {
    height: 2,
    backgroundColor: colors.surfaceInverse,
    borderRadius: 999,
    marginTop: 12,
    marginBottom: 12,
    opacity: 0.95,
  },
  routeArrowWrap: {
    marginLeft: 22,
    marginVertical: 4,
  },
  activeExpandedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 8,
  },
  activeExpandedMain: {
    flex: 1,
    marginRight: 12,
  },
  routePointCompact: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  routeTextWrap: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 12 },
  routeText: { color: colors.textMuted, fontSize: 14, flex: 1, fontWeight: '600' },
  precisionBadge: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderColor: colors.border,
  },
  precisionBadgeText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  courierMiniMeta: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  actionIconColumn: {
    width: 56,
    alignItems: 'center',
    gap: 10,
    paddingTop: 6,
  },
  actionIconBtn: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 10,
  },
  bottomHalfAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  bottomHalfActionPrimary: {
    backgroundColor: colors.accentStrong,
  },
  bottomHalfActionSuccess: {
    backgroundColor: colors.success,
  },
  bottomHalfActionCancel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.dangerSurface,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  bottomHalfActionText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '900',
  },
  bottomHalfActionTextSuccess: {
    color: colors.onSuccess,
  },
  bottomHalfActionCancelText: {
    color: colors.dangerTextStrong,
    fontSize: 14,
    fontWeight: '900',
  },
  bottomPrimaryFull: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.accentStrong,
    paddingVertical: 15,
    paddingHorizontal: 18,
  },
  bottomPrimaryFullSuccess: {
    backgroundColor: colors.success,
  },
  bottomPrimaryIcon: {
    marginRight: 8,
  },
  bottomPrimaryFullText: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: '900',
  },
  bottomPrimaryFullTextSuccess: {
    color: colors.onSuccess,
  },
});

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
      label: 'На месте',
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => {
        onRideStatusChange?.('DRIVER_ARRIVED');
        onShowDriverNotice?.('Вы на месте', 'Клиент получил уведомление, что вы подъехали.');
      },
    });
  }

  if (rideStatus === 'DRIVER_ARRIVED') {
    actions.push({
      label: 'В путь',
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => onRideStatusChange?.('IN_PROGRESS'),
    });
  }

  if (rideStatus === 'IN_PROGRESS') {
    actions.push({
      label: 'Завершить',
      icon: 'checkmark-outline',
      tone: 'success',
      placement: 'primary',
      onPress: onCompleteRide,
    });
  }

  if (hasPassengerPhone) {
    actions.push({
      label: 'Позвонить',
      icon: 'call-outline',
      tone: 'default',
      placement: 'icon',
      onPress: onCallPassenger,
    });
  }

  actions.push({
    label: 'Чат',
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
      label: 'Отменить заказ',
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
      label: 'На месте',
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => onCourierStatusChange?.('COURIER_ARRIVED'),
    });
  }

  if (courierStatus === 'COURIER_ARRIVED' || courierStatus === 'PICKED_UP') {
    actions.push({
      label: 'К получателю',
      icon: 'paper-plane-outline',
      tone: 'primary',
      placement: 'primary',
      onPress: () => onCourierStatusChange?.('TO_RECIPIENT'),
    });
  }

  if (courierStatus === 'TO_RECIPIENT' || courierStatus === 'DELIVERING') {
    actions.push({
      label: 'Доставлено',
      icon: 'checkmark-outline',
      tone: 'success',
      placement: 'primary',
      onPress: () => onCourierStatusChange?.('DELIVERED'),
    });
  }

  return actions.filter((action) => !!action.onPress);
}
