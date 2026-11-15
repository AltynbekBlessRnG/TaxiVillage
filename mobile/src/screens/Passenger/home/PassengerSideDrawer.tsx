import React from 'react';
import {
  Animated,
  Dimensions,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TouchableOpacity } from '../../../components/Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveApiAssetUrl } from '../../../utils/assets';
import { colors } from '../../../theme/colors';
import { formatPhoneInput } from '../../../utils/phone';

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
  onOpenFavoriteAddresses: () => void;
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
  onOpenFavoriteAddresses,
  onLogout,
}) => {
  const insets = useSafeAreaInsets();
  const avatarUri = resolveApiAssetUrl(avatarUrl);
  // Words alone made every row look the same; the icon is what the eye finds first.
  const items: Array<{
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    unread: number;
    onPress: () => void;
  }> = [
    { label: 'Личный кабинет', icon: 'person-outline', unread: 0, onPress: onOpenProfile },
    { label: 'Уведомления', icon: 'notifications-outline', unread: unreadNotificationsCount, onPress: onOpenNotifications },
    { label: 'Сообщения', icon: 'chatbubble-outline', unread: unreadMessagesCount, onPress: onOpenMessages },
    { label: 'История заказов', icon: 'time-outline', unread: 0, onPress: onOpenRideHistory },
    { label: 'Мои адреса', icon: 'location-outline', unread: 0, onPress: onOpenFavoriteAddresses },
  ];

  return (
    <>
    {visible ? (
      <Animated.View style={[styles.menuBackdrop, { opacity: menuBackdropOpacity }]}>
        <Pressable
          style={styles.flexFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Закрыть меню"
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
            <Text style={styles.drName}>{fullName || phone || 'Профиль'}</Text>
            {phone ? <Text style={styles.drPhone}>{formatPhoneInput(phone)}</Text> : null}
          </View>
        </View>
      </View>

      <ScrollView style={styles.drawerScroll}>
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
            <Text style={[styles.drawerText, styles.logoutText]}>Выйти</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>
    </Animated.View>
  </>
  );
};

const styles = StyleSheet.create({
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
  drName: { color: colors.white, fontSize: 22, fontWeight: '800' },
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
});
