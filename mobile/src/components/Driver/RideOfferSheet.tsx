import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
  Easing,
} from 'react-native';
import { TouchableOpacity } from '../Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { colors, themed } from '../../theme/colors';
import { alertNewOffer, alertOfferEnding, stopOfferAlert } from '../../utils/offerAlert';
import { ridePayment, type RidePromoState } from '../../utils/ridePromo';
import { t } from '../../i18n';

/** The second reminder, while there is still time to read and tap. */
const HURRY_AT_SECONDS = 8;

const { height } = Dimensions.get('window');

// Confident arrival: fast off the mark, long settle, no bounce. A spring that
// overshoots reads as playful, and this is the moment a driver has to decide.
const ARRIVE = Easing.bezier(0.16, 1, 0.3, 1);

/** Used when the server does not say how long the offer stands. */
const DEFAULT_OFFER_SECONDS = 30;

interface RideOffer {
  id: string;
  fromAddress: string;
  toAddress: string;
  comment?: string;
  stops?: Array<{ address: string }>;
  estimatedPrice?: number;
  promoState?: RidePromoState | null;
  promoDiscount?: number | string | null;
  hasRoute?: boolean;
  pickupLocationPrecision?: 'EXACT' | 'LANDMARK_TEXT';
  dropoffLocationPrecision?: 'EXACT' | 'LANDMARK_TEXT';
  passenger?: { user?: { phone?: string | null } | null } | null;
  pickupDistanceKm?: number;
  pickupEtaMinutes?: number;
  offerExpiresInSeconds?: number;
}

interface Props {
  offer: RideOffer | null;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  variant?: 'taxi' | 'courier';
}

export const RideOfferSheet: React.FC<Props> = ({
  offer,
  onAccept,
  onReject,
  variant = 'taxi',
}) => {
  const insets = useSafeAreaInsets();
  const slideAnim = useRef(new Animated.Value(height)).current;
  const priceAnim = useRef(new Animated.Value(0)).current;
  // 1 = all the time left, 0 = gone. Drained continuously, so the bar moves
  // like a clock hand instead of jumping once a second.
  const timeAnim = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReduceMotion();
  const totalSeconds = offer?.offerExpiresInSeconds ?? DEFAULT_OFFER_SECONDS;
  const [secondsLeft, setSecondsLeft] = useState(totalSeconds);
  const offerId = offer?.id ?? null;

  // The card rises with the chime, and the price lands a beat later: the one
  // number the driver decides on arrives last, so the eye ends up on it.
  useEffect(() => {
    if (!offerId) {
      return;
    }
    if (reduceMotion) {
      slideAnim.setValue(0);
      priceAnim.setValue(1);
      return;
    }
    slideAnim.setValue(height * 0.6);
    priceAnim.setValue(0);
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 420,
        easing: ARRIVE,
        useNativeDriver: true,
      }),
      Animated.timing(priceAnim, {
        toValue: 1,
        duration: 360,
        delay: 160,
        easing: ARRIVE,
        useNativeDriver: true,
      }),
    ]).start();
  }, [offerId, priceAnim, reduceMotion, slideAnim]);

  useEffect(() => {
    if (!offerId) {
      return undefined;
    }
    timeAnim.setValue(1);
    const drain = Animated.timing(timeAnim, {
      toValue: 0,
      duration: totalSeconds * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    drain.start();
    return () => drain.stop();
  }, [offerId, timeAnim, totalSeconds]);

  // The server moves the offer to the next driver on its own timer; this just
  // shows the driver how much of it is left instead of letting the card vanish.
  useEffect(() => {
    if (!offerId) {
      return;
    }

    setSecondsLeft(totalSeconds);
    alertNewOffer();
    const interval = setInterval(() => {
      setSecondsLeft((value) => (value > 0 ? value - 1 : 0));
    }, 1000);

    return () => {
      clearInterval(interval);
      stopOfferAlert();
    };
  }, [offerId, totalSeconds]);

  useEffect(() => {
    if (offerId && secondsLeft === HURRY_AT_SECONDS) {
      alertOfferEnding();
    }
  }, [offerId, secondsLeft]);

  if (!offer) return null;

  const price = offer.estimatedPrice ? Math.round(offer.estimatedPrice) : '—';
  const payment = ridePayment(offer);
  const accentColor = variant === 'courier' ? colors.warning : colors.info;
  const urgent = secondsLeft <= 10;

  return (
    <Animated.View style={[styles.container, { transform: [{ translateY: slideAnim }] }]}>
      <View style={[styles.workspace, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.handleLine} />
        <View style={styles.header}>
          <Text style={styles.newOrderText}>{t("Новый заказ")}</Text>
          <Animated.Text
            style={[
              styles.priceText,
              {
                color: accentColor,
                opacity: priceAnim,
                transform: [
                  { scale: priceAnim.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) },
                ],
              },
            ]}
          >
            {price} ₸
          </Animated.Text>
        </View>

        {payment.isFree ? (
          <View style={styles.promoRow}>
            <Ionicons name="gift" size={16} color={colors.successText} />
            <Text style={styles.promoText}>{t("Для клиента бесплатно до {0} ₸. Эти деньги вам переведёт Zhetysu Go", [payment.discount])}</Text>
          </View>
        ) : null}

        <View style={styles.timerRow}>
          <View style={styles.timerTrack}>
            <Animated.View
              style={[
                styles.timerFill,
                {
                  backgroundColor: urgent ? colors.danger : accentColor,
                  transform: [{ scaleX: timeAnim }],
                },
              ]}
            />
          </View>
          <Text style={[styles.timerText, urgent && styles.timerTextUrgent]}>{t("{0} с", [secondsLeft])}</Text>
        </View>

        {offer.pickupDistanceKm !== undefined ? (
          <View style={styles.pickupRow}>
            <Text style={styles.pickupLabel}>{t("До подачи")}</Text>
            <Text style={styles.pickupValue}>
              {offer.pickupDistanceKm} {" "}{t("км")}{offer.pickupEtaMinutes ? t(" · {0} мин", [offer.pickupEtaMinutes]) : ''}
            </Text>
          </View>
        ) : null}

        {offer.hasRoute === false && (
          <View style={styles.warningBox}>
            <Ionicons name="warning" size={16} color={colors.warning} />
            <Text style={styles.warningText}>{t("Точки нет на карте. Ориентируйтесь по тексту.")}</Text>
          </View>
        )}

        <View style={styles.routeBox}>
          <View style={styles.routePoint}>
            <View style={[styles.dot, { backgroundColor: colors.info }]} />
            <View style={styles.addressWrap}>
              <Text style={styles.addressText} numberOfLines={3}>
                {offer.fromAddress}
              </Text>
              {offer.pickupLocationPrecision === 'LANDMARK_TEXT' ? (
                <View style={styles.precisionBadge}>
                  <Text style={styles.precisionBadgeText}>{t("Ориентир")}</Text>
                </View>
              ) : null}
            </View>
          </View>

          {offer.stops?.map((stop, idx) => (
            <View key={idx} style={styles.routePoint}>
              <View style={[styles.dot, { backgroundColor: colors.foodStrong }]} />
              <Text style={[styles.addressText, styles.addressFlex]} numberOfLines={2}>{t("Заезд: {0}", [stop.address])}</Text>
            </View>
          ))}

          <View style={styles.routePoint}>
            <View style={[styles.dot, { backgroundColor: colors.danger }]} />
            <View style={styles.addressWrap}>
              <Text style={styles.addressText} numberOfLines={3}>
                {offer.toAddress}
              </Text>
              {offer.dropoffLocationPrecision === 'LANDMARK_TEXT' ? (
                <View style={styles.precisionBadge}>
                  <Text style={styles.precisionBadgeText}>{t("Ориентир")}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {offer.comment ? (
          <View style={styles.commentBox}>
            <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.textTertiary} />
            <Text style={styles.commentText}>{offer.comment}</Text>
          </View>
        ) : null}

        <View style={styles.buttonsRow}>
          <TouchableOpacity style={styles.rejectBtn} onPress={() => onReject(offer.id)}>
            <Text style={styles.rejectBtnText}>{t("Пропустить")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.acceptBtn, { backgroundColor: accentColor }]}
            onPress={() => onAccept(offer.id)}
          >
            <Text style={styles.acceptBtnText}>{t("Принять")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = themed(() => StyleSheet.create({
  // Прибиваем к низу
  container: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 1000 },

  // Монолитная панель
  workspace: {
    backgroundColor: colors.sheet,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 24,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderTopWidth: 1,
    borderColor: colors.sheetEdge,
  },
  handleLine: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.sheetGrabber,
    marginBottom: 14,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  newOrderText: { color: colors.text, fontSize: 22, fontWeight: '900' },
  priceText: { color: colors.info, fontSize: 32, fontWeight: '900' },
  promoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: colors.successSurface,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  promoText: { flex: 1, color: colors.successText, fontSize: 13, fontWeight: '700' },
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  timerTrack: {
    flex: 1,
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.sheetRaised,
    overflow: 'hidden',
  },
  // Scaled from its left edge as time runs out.
  timerFill: { width: '100%', height: '100%', transformOrigin: 'left' },
  timerText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '800',
    minWidth: 44,
    textAlign: 'right',
  },
  timerTextUrgent: { color: colors.dangerTextStrong },
  pickupRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  pickupLabel: { color: colors.textTertiary, fontSize: 13, fontWeight: '700' },
  pickupValue: { color: colors.text, fontSize: 16, fontWeight: '900' },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.warning,
    marginBottom: 12,
  },
  warningText: { color: colors.warning, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  routeBox: {
    backgroundColor: colors.sheetCard,
    padding: 14,
    borderRadius: 24,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  // Addresses here are often landmarks ("возле Алатау, синий забор") that
  // only make sense whole, so they wrap instead of cutting off; the dot stays
  // beside the first line.
  routePoint: { flexDirection: 'row', alignItems: 'flex-start', marginVertical: 6 },
  addressWrap: { flex: 1 },
  addressFlex: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 15, marginTop: 5 },
  addressText: { color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  precisionBadge: {
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  precisionBadgeText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  commentBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14, paddingHorizontal: 2 },
  commentText: { color: colors.textMuted, fontSize: 15, flexShrink: 1 },
  buttonsRow: { flexDirection: 'row', gap: 12 },
  rejectBtn: {
    flex: 1,
    backgroundColor: colors.sheetCard,
    paddingVertical: 18,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  rejectBtnText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  acceptBtn: {
    flex: 1.6,
    paddingVertical: 18,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnText: { color: colors.onAccent, fontSize: 19, fontWeight: '900' },
}));
