import React, { useEffect, useState } from 'react';
import { Text } from '../../../theme/Typography';
import {
  Animated,
  Dimensions,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../../../components/Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveApiAssetUrl } from '../../../utils/assets';
import { colors, themed } from '../../../theme/colors';
import { formatPhoneInput } from '../../../utils/phone';
import { apiClient } from '../../../api/client';
import type { RidePromoStatus } from './useRideQuote';
import { t } from '../../../i18n';

const { width } = Dimensions.get('window');
// Most of a phone, but not a wall of menu on a tablet or an unfolded phone.
const DRAWER_WIDTH = Math.min(width * 0.8, 360);

interface Props {
  visible: boolean;
  sideMenuAnim: Animated.Value;
  menuBackdropOpacity: Animated.Value;
  fullName?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  onClose: () => void;
  onOpenProfile: () => void;
  onOpenNotifications: () => void;
  onOpenMessages: () => void;
  onOpenRideHistory: () => void;
  onOpenCashback: () => void;
  onOpenFavoriteAddresses: () => void;
  onOpenGuide: () => void;
  onLogout: () => Promise<void> | void;
}

export const PassengerSideDrawer: React.FC<Props> = ({
  visible,
  sideMenuAnim,
  menuBackdropOpacity,
  fullName,
  phone,
  avatarUrl,
  unreadNotificationsCount,
  unreadMessagesCount,
  onClose,
  onOpenProfile,
  onOpenNotifications,
  onOpenMessages,
  onOpenRideHistory,
  onOpenCashback,
  onOpenFavoriteAddresses,
  onOpenGuide,
  onLogout,
}) => {
  const insets = useSafeAreaInsets();
  const [promo, setPromo] = useState<RidePromoStatus | null>(null);
  const [cashbackBalance, setCashbackBalance] = useState(0);
  // Refreshed on every open: the count changes after each ride.
  useEffect(() => {
    if (!visible) {
      return;
    }
    let active = true;
    apiClient
      .get('/promo/cashback')
      .then((res) => {
        if (!active) return;
        setPromo(res.data?.promo ?? null);
        setCashbackBalance(Number(res.data?.balance ?? 0));
      })
      .catch(() => active && setPromo(null));
    return () => {
      active = false;
    };
  }, [visible]);
  const avatarUri = resolveApiAssetUrl(avatarUrl);
  // Words alone made every row look the same; the icon is what the eye finds first.
  const items: Array<{
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    unread: number;
    onPress: () => void;
  }> = [
    { label: t("Личный кабинет"), icon: 'person-outline', unread: 0, onPress: onOpenProfile },
    { label: t("Уведомления"), icon: 'notifications-outline', unread: unreadNotificationsCount, onPress: onOpenNotifications },
    { label: t("Сообщения"), icon: 'chatbubble-outline', unread: unreadMessagesCount, onPress: onOpenMessages },
    { label: t("История заказов"), icon: 'time-outline', unread: 0, onPress: onOpenRideHistory },
    { label: t("Мои адреса"), icon: 'location-outline', unread: 0, onPress: onOpenFavoriteAddresses },
    { label: t("Как пользоваться"), icon: 'help-circle-outline', unread: 0, onPress: onOpenGuide },
  ];

  return (
    <>
    {visible ? (
      <Animated.View style={[styles.menuBackdrop, { opacity: menuBackdropOpacity }]}>
        <Pressable
          style={styles.flexFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("Закрыть меню")}
        />
      </Animated.View>
    ) : null}

    <Animated.View
      style={[styles.sideDrawer, { transform: [{ translateX: sideMenuAnim }] }]}
      // Closed, the drawer is only slid off-screen; keep screen readers out.
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      <View style={[styles.drawerHeader, { paddingTop: Math.max(insets.top, 12) + 16 }]}>
        <View style={styles.avatarRow}>
          <View style={styles.avatarCircle}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>
                {((fullName || phone || 'П')
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join('') || 'П')
                  .toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.headerTextWrap}>
            <Text style={styles.drName}>{fullName || phone || t("Профиль")}</Text>
            {phone ? <Text style={styles.drPhone}>{formatPhoneInput(phone)}</Text> : null}
          </View>
        </View>
      </View>

      <ScrollView style={styles.drawerScroll}>
        {promo?.active || cashbackBalance > 0 ? (
          <TouchableOpacity
            style={styles.promoCard}
            onPress={onOpenCashback}
            accessibilityRole="button"
            accessibilityLabel={t("Бонусы: {0} тенге", [Math.round(cashbackBalance)])}
          >
            <View style={styles.promoHead}>
              <Ionicons name="gift" size={18} color={colors.successText} />
              <Text style={styles.promoTitle}>{t("Кэшбэк за каждую 2-ю поездку")}</Text>
              <Text style={styles.promoBalance}>{Math.round(cashbackBalance)} ₸</Text>
            </View>
            {promo?.active ? (
              <Text style={styles.promoLine}>
                {promo.cashbackLeft === 0
                  ? t("Вы получили весь кэшбэк по акции")
                  : promo.nextCashback
                    ? t("За следующую поездку вернём до {0} ₸", [Math.round(promo.cap)])
                    : t("Следующая обычная, а за ту, что после неё, вернём до {0} ₸", [Math.round(promo.cap)])}
              </Text>
            ) : null}
            <Text style={styles.promoCount}>{t("Открыть бонусы и вывести на Kaspi")}</Text>
          </TouchableOpacity>
        ) : null}
        {items.map((item) => (
          <TouchableOpacity key={item.label} style={styles.drawerItem} onPress={item.onPress}>
            <View style={styles.drawerItemRow}>
              <Ionicons name={item.icon} size={22} color={colors.sheetTextSecondary} style={styles.drawerIcon} />
              <Text style={styles.drawerText}>{item.label}</Text>
              {item.unread > 0 ? (
                <View style={styles.drawerBadge}>
                  <Text style={styles.drawerBadgeText}>{item.unread > 99 ? '99+' : item.unread}</Text>
                </View>
              ) : null}
            </View>
          </TouchableOpacity>
        ))}

        <TouchableOpacity style={[styles.drawerItem, styles.logoutItem]} onPress={() => void onLogout()}>
          <View style={styles.drawerItemRow}>
            <Ionicons name="log-out-outline" size={22} color={colors.dangerTextStrong} style={styles.drawerIcon} />
            <Text style={[styles.drawerText, styles.logoutText]}>{t("Выйти")}</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>
    </Animated.View>
  </>
  );
};

const styles = themed(() => StyleSheet.create({
  promoCard: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.successSurface,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  promoHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  promoTitle: { color: colors.successText, fontSize: 14, fontWeight: '800', flex: 1 },
  promoBalance: { color: colors.successText, fontSize: 16, fontWeight: '900' },
  promoLine: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 8 },
  promoCount: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: 4 },
  flexFill: { flex: 1 },
  menuBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 900 },
  sideDrawer: {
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
  drawerHeader: { backgroundColor: colors.sheetCard, padding: 28 },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.textMuted,
    fontSize: 20,
    fontWeight: '900',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 28,
  },
  headerTextWrap: {
    flex: 1,
  },
  drName: { color: colors.text, fontSize: 22, fontWeight: '800' },
  drPhone: { color: colors.sheetTextSecondary, fontSize: 15, marginTop: 6 },
  drawerScroll: { padding: 20 },
  drawerItem: { paddingVertical: 20, borderBottomWidth: 1, borderBottomColor: colors.sheetCard },
  drawerItemRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  drawerIcon: { width: 24, textAlign: 'center' },
  drawerText: { flex: 1, color: colors.textMuted, fontSize: 17, fontWeight: '500' },
  drawerBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    paddingHorizontal: 8,
    backgroundColor: colors.dangerStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerBadgeText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  logoutItem: { marginTop: 20 },
  logoutText: { color: colors.dangerTextStrong },
}));
