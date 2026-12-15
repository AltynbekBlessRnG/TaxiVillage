import React from 'react';
import {
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../../components/Touchable';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, themed } from '../../../theme/colors';
import { currentLanguage, t } from '../../../i18n';

type Service = 'Такси' | 'Курьер' | 'Еда' | 'Межгород' | 'Грузовое';

const SERVICES: Service[] = ['Такси', 'Курьер', 'Еда', 'Межгород', 'Грузовое'];

/** The button row is narrow: «Жүк тасымалы» is two lines, so it is «Жүк» here. */
const serviceLabel = (service: Service) =>
  service === 'Грузовое' && currentLanguage() === 'kk' ? t("Жүк") : t(service);

/** Emoji render at the vendor's whim and read as stickers next to the UI. */
const SERVICE_ICONS: Record<Exclude<Service, 'Грузовое'>, keyof typeof Ionicons.glyphMap> = {
  'Такси': 'car',
  'Курьер': 'cube',
  'Еда': 'fast-food',
  'Межгород': 'trail-sign',
};

interface Props {
  fromAddress: string;
  toAddress: string;
  activeService: Service;
  activeRideId: string | null;
  activeRide: any;
  activeCourierOrderId: string | null;
  onOpenMenu: () => void;
  onOpenSearch: (field: 'from' | 'to') => void;
  onRecenter: () => void;
  onOpenActiveRide: () => void;
  onOpenActiveCourier: () => void;
  onSelectService: (service: Service) => void;
  unreadNotificationsCount: number;
}

export const PassengerIdleOverlay: React.FC<Props> = ({
  fromAddress,
  toAddress,
  activeService,
  activeRideId,
  activeRide,
  activeCourierOrderId,
  onOpenMenu,
  onOpenSearch,
  onRecenter,
  onOpenActiveRide,
  onOpenActiveCourier,
  onSelectService,
  unreadNotificationsCount,
}) => {
  // Notches, punch holes and the home indicator all live in this overlay's
  // space, so every anchored element is offset by the real inset.
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, 12);
  const bottomInset = Math.max(insets.bottom, 16);

  return (
    <View style={styles.uiOverlay} pointerEvents="box-none">
      <TouchableOpacity
        style={[styles.burgerBtn, { top: topInset + 8 }]}
        onPress={onOpenMenu}
        accessibilityRole="button"
        accessibilityLabel={
          unreadNotificationsCount > 0
            ? t("Меню, непрочитанных уведомлений: {0}", [unreadNotificationsCount])
            : t("Меню")
        }
      >
        <Ionicons name="menu" size={24} color={colors.text} />
        {unreadNotificationsCount > 0 ? (
          <View style={styles.burgerBadge}>
            <Text style={styles.burgerBadgeText}>
              {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <View style={[styles.ashenSearchCard, { marginTop: topInset + 66 }]}>
        <TouchableOpacity style={styles.ashenRow} onPress={() => onOpenSearch('from')}>
          <View style={styles.dotBlue} />
          <Text style={styles.ashenInputText} numberOfLines={1}>
            {/* A parcel is picked up, not the person, so the courier tab asks it that way. */}
            {activeService === 'Курьер' && fromAddress === 'Откуда вас забрать?'
              ? t("Откуда забрать?")
              : t(fromAddress)}
          </Text>
        </TouchableOpacity>

        <View style={styles.zincDivider} />

        <TouchableOpacity style={styles.ashenRow} onPress={() => onOpenSearch('to')}>
          <View style={styles.squareRed} />
          <Text
            style={toAddress ? styles.ashenInputText : styles.placeholderZinc}
            numberOfLines={1}
          >
            {toAddress || (activeService === 'Курьер' ? t("Куда доставить?") : t("Куда едем?"))}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.recenterBtn, { bottom: bottomInset + 190 }]}
        onPress={onRecenter}
        accessibilityRole="button"
        accessibilityLabel={t("Показать моё местоположение")}
      >
        <View style={styles.recenterOuter}>
          <View style={styles.recenterInner} />
        </View>
      </TouchableOpacity>

      {activeRideId && !activeRide ? (
        <TouchableOpacity
          style={[styles.activeRideBanner, { bottom: bottomInset + 120 }]}
          onPress={onOpenActiveRide}
          accessibilityRole="button"
          accessibilityLabel={t("У вас есть активная поездка. Открыть")}
        >
          <View style={styles.dotGreen} />
          <Text style={styles.activeRideText}>{t("У вас есть активная поездка")}</Text>
          <Ionicons name="chevron-forward" size={24} color={colors.white} style={styles.activeRideArrow} />
        </TouchableOpacity>
      ) : null}

      {!activeRideId && activeCourierOrderId ? (
        <TouchableOpacity
          style={[
            styles.activeRideBanner,
            styles.activeCourierBanner,
            { bottom: bottomInset + 120 },
          ]}
          onPress={onOpenActiveCourier}
          accessibilityRole="button"
          accessibilityLabel={t("У вас есть активная доставка. Открыть")}
        >
          <View style={styles.dotGreen} />
          <Text style={styles.activeRideText}>{t("У вас есть активная доставка")}</Text>
          <Ionicons name="chevron-forward" size={24} color={colors.white} style={styles.activeRideArrow} />
        </TouchableOpacity>
      ) : null}

      <View style={[styles.bottomAshenBar, { bottom: bottomInset + 12 }]}>
        {SERVICES.map((service) => (
          <TouchableOpacity
            key={service}
            style={styles.servicePill}
            onPress={() => onSelectService(service)}
            accessibilityRole="button"
            accessibilityLabel={t(service)}
            accessibilityState={{ selected: activeService === service }}
          >
            <View
              style={[
                styles.serviceCircle,
                activeService === service && styles.serviceCircleActive,
              ]}
            >
              {/* Ionicons has no truck; a bus read as "межгород". */}
              {service === 'Грузовое' ? (
                <MaterialCommunityIcons
                  name="truck"
                  size={26}
                  color={activeService === service ? colors.bg : colors.textMuted}
                />
              ) : (
                <Ionicons
                  name={SERVICE_ICONS[service]}
                  size={24}
                  color={activeService === service ? colors.bg : colors.textMuted}
                />
              )}
            </View>
            <Text
              style={[styles.serviceLabel, activeService === service && styles.serviceLabelActive]}
            >
              {serviceLabel(service)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  uiOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 10 },
  burgerBtn: {
    position: 'absolute',
    left: 20,
    width: 46,
    height: 46,
    backgroundColor: colors.surface,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    zIndex: 100,
  },
  burgerBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burgerBadgeText: { color: colors.white, fontSize: 11, fontWeight: '900' },
  ashenSearchCard: {
    marginHorizontal: 16,
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 15,
  },
  ashenRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  ashenInputText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '500' },
  placeholderZinc: { color: colors.textTertiary, fontSize: 16, flex: 1 },
  zincDivider: { height: 1, backgroundColor: colors.surfaceRaised, marginVertical: 4, marginLeft: 28 },
  dotBlue: { width: 8, height: 8, backgroundColor: colors.info, borderRadius: 4, marginRight: 15 },
  squareRed: { width: 8, height: 8, backgroundColor: colors.danger, marginRight: 15 },
  recenterBtn: {
    position: 'absolute',
    right: 20,
    width: 50,
    height: 50,
    backgroundColor: colors.surface,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  recenterOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recenterInner: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.surfaceInverse,
  },
  activeRideBanner: {
    position: 'absolute',
    left: 20,
    right: 20,
    backgroundColor: colors.success,
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeCourierBanner: {
    backgroundColor: colors.warning,
  },
  dotGreen: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.white, marginRight: 12 },
  activeRideText: { color: colors.white, fontSize: 16, fontWeight: '700', flex: 1 },
  activeRideArrow: { color: colors.white, fontSize: 24, fontWeight: '300' },
  bottomAshenBar: {
    position: 'absolute',
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  // Five services share the width: each takes a fifth, the circle stays tappable.
  servicePill: { alignItems: 'center', flex: 1 },
  serviceCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.shadow,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  serviceCircleActive: {
    backgroundColor: colors.surfaceInverse,
    borderColor: colors.text,
  },
  serviceLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 8,
    textAlign: 'center',
  },
  serviceLabelActive: { color: colors.text },
}));
