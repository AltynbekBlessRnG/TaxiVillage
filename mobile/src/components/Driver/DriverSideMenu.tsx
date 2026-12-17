import React, { useEffect, useMemo, useRef } from 'react';
import { Text } from '../../theme/Typography';
import {
  View,
  StyleSheet,
  Animated,
  BackHandler,
  Dimensions,
  Pressable,
  Image,
} from 'react-native';
import { drawerTiming } from '../../theme/motion';
import { TouchableOpacity } from '../Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { resolveApiAssetUrl } from '../../utils/assets';
import { colors, themed } from '../../theme/colors';
import { formatPhoneInput } from '../../utils/phone';
import { t } from '../../i18n';

const { width } = Dimensions.get('window');
// Most of a phone, but not a wall of menu on a tablet or an unfolded phone.
const DRAWER_WIDTH = Math.min(width * 0.8, 360);

interface DriverSideMenuProps {
  isOpen: boolean;
  onClose: () => void;
  profile: { fullName?: string; phone?: string; balance?: number; rating?: number; user?: { avatarUrl?: string | null } } | null;
  unreadNotificationsCount?: number;
  unreadMessagesCount?: number;
  onNavigate: (screen: string) => void;
  onLogout: () => void;
}

export const DriverSideMenu: React.FC<DriverSideMenuProps> = ({
  isOpen,
  onClose,
  profile,
  unreadNotificationsCount = 0,
  unreadMessagesCount = 0,
  onNavigate,
  onLogout,
}) => {
  const insets = useSafeAreaInsets();
  const slideAnim = useRef(new Animated.Value(-width)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();
  const avatarUri = useMemo(() => resolveApiAssetUrl(profile?.user?.avatarUrl), [profile?.user?.avatarUrl]);
  const initials = useMemo(
    () =>
      ((profile?.fullName || profile?.phone || 'В')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join('') || 'В').toUpperCase(),
    [profile?.fullName, profile?.phone],
  );

  const menuEntries = useMemo(
    (): Array<{
      label: string;
      icon: keyof typeof Ionicons.glyphMap;
      onPress: () => void;
      badge?: number;
    }> => [
      {
        label: t("Уведомления"),
        icon: 'notifications-outline',
        onPress: () => onNavigate('Notifications'),
        badge: unreadNotificationsCount,
      },
      {
        label: t("Сообщения"),
        icon: 'chatbubble-ellipses-outline',
        onPress: () => onNavigate('Messages'),
        badge: unreadMessagesCount,
      },
      { label: t("Мой профиль"), icon: 'person-outline', onPress: () => onNavigate('DriverProfile') },
      { label: t("Баланс"), icon: 'wallet-outline', onPress: () => onNavigate('DriverBalance') },
      { label: t("История поездок"), icon: 'time-outline', onPress: () => onNavigate('RideHistory') },
      { label: t("Грузовые заказы"), icon: 'cube-outline', onPress: () => onNavigate('CargoDriver') },
      { label: t("Как пользоваться"), icon: 'help-circle-outline', onPress: () => onNavigate('Guide') },
    ],
    [onNavigate, unreadMessagesCount, unreadNotificationsCount],
  );

  useEffect(() => {
    Animated.parallel([
      Animated.timing(slideAnim, drawerTiming(isOpen, reduceMotion, isOpen ? 0 : -width)),
      Animated.timing(fadeAnim, drawerTiming(isOpen, reduceMotion, isOpen ? 1 : 0))
    ]).start();
  }, [fadeAnim, isOpen, reduceMotion, slideAnim]);

  // The menu is a plain overlay, not a Modal, so Android Back would leave the
  // screen instead of closing it.
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [isOpen, onClose]);

  return (
    <View
      style={styles.overlay}
      pointerEvents={isOpen ? 'auto' : 'none'}
      // Closed, the menu sits off-screen; keep screen readers out of it, and
      // while open keep them out of the map behind it.
      accessibilityElementsHidden={!isOpen}
      importantForAccessibility={isOpen ? 'auto' : 'no-hide-descendants'}
      accessibilityViewIsModal={isOpen}
    >
      {/* Темный фон */}
      <Animated.View style={[styles.backdrop, { opacity: fadeAnim }]}>
        <Pressable
          style={{ flex: 1 }}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("Закрыть меню")}
        />
      </Animated.View>

      {/* Само меню */}
      <Animated.View style={[styles.drawer, { transform: [{ translateX: slideAnim }] }]}>
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 16 }]}>
          <View style={styles.avatarRow}>
            <View style={styles.avatarCircle}>
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
              ) : (
                <Text style={styles.avatarText}>{initials}</Text>
              )}
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={styles.name}>{profile?.fullName || profile?.phone || t("Водитель")}</Text>
              {profile?.phone ? <Text style={styles.phone}>{formatPhoneInput(profile.phone)}</Text> : null}
            </View>
          </View>
          
          <View style={styles.statsRow}>
            <Text style={styles.statValue}>
              {Math.round(Number(profile?.balance ?? 0))} ₸ <Text style={styles.statLabel}>{t("баланс")}</Text>
            </Text>
            <Text style={styles.statValueYellow}>{(profile?.rating ?? 5).toFixed(1)} ★</Text>
          </View>
        </View>

        <View style={styles.menuItems}>
          {menuEntries.map((entry) => (
            <TouchableOpacity
              key={entry.label}
              style={styles.menuItem}
              onPress={entry.onPress}
              accessibilityRole="button"
              accessibilityLabel={entry.label}
            >
              <View style={styles.menuItemRow}>
                <Ionicons name={entry.icon} size={22} color={colors.sheetTextSecondary} style={styles.menuItemIcon} />
                <Text style={styles.menuItemText}>{entry.label}</Text>
                {entry.badge ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{entry.badge > 99 ? '99+' : entry.badge}</Text>
                  </View>
                ) : null}
              </View>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={[styles.menuItem, styles.logoutItem]}
            onPress={onLogout}
            accessibilityRole="button"
          >
            <View style={styles.menuItemRow}>
              <Ionicons name="log-out-outline" size={22} color={colors.dangerTextStrong} style={styles.menuItemIcon} />
              <Text style={[styles.menuItemText, styles.logoutText]}>{t("Выйти")}</Text>
            </View>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  // zIndex only orders siblings, so the backdrop and drawer inside this
  // wrapper cannot rise above the map buttons and status sheet on their own:
  // the wrapper itself has to sit above them (elevation is that on Android).
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1000, elevation: 1000 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 900 },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    backgroundColor: colors.sheet,
    zIndex: 1000,
    borderRightWidth: 1,
    borderColor: colors.sheetBorder,
    borderTopRightRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
  },
  header: { backgroundColor: colors.sheetCard, padding: 24 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarText: { color: colors.textMuted, fontSize: 20, fontWeight: '900' },
  headerTextWrap: { flex: 1 },
  name: { color: colors.text, fontSize: 21, fontWeight: '800' },
  phone: { color: colors.sheetTextSecondary, fontSize: 15, marginTop: 4 },
  statsRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 16, gap: 18 },
  statValue: { color: colors.text, fontSize: 16, fontWeight: '800' },
  statLabel: { color: colors.sheetTextSecondary, fontSize: 14, fontWeight: '600' },
  statValueYellow: { color: colors.warning, fontSize: 16, fontWeight: '800' },
  menuItems: { padding: 20, flex: 1 },
  menuItem: { paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: colors.sheetCard },
  menuItemRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  menuItemIcon: { width: 24, textAlign: 'center' },
  menuItemText: { color: colors.textMuted, fontSize: 17, fontWeight: '500', flex: 1 },
  logoutItem: { marginTop: 16, borderBottomWidth: 0 },
  logoutText: { color: colors.dangerTextStrong },
  badge: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 8,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.white, fontSize: 12, fontWeight: '800' },
}));
