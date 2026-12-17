import React from 'react';
import { Text } from '../../theme/Typography';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, themed } from '../../theme/colors';
import { StatusDot } from '../../components/StatusDot';
import { formatPhoneInput } from '../../utils/phone';
import { t } from '../../i18n';

type Props = {
  visible: boolean;
  sideMenuAnim: Animated.Value;
  menuBackdropOpacity: Animated.Value;
  name?: string | null;
  phone?: string | null;
  isOpen?: boolean;
  onClose: () => void;
  onOpenMenuEditor: () => void;
  onOpenOrders: () => void;
  onOpenPreview: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
  onLogout: () => void;
};

export const MerchantSideDrawer: React.FC<Props> = ({
  visible,
  sideMenuAnim,
  menuBackdropOpacity,
  name,
  phone,
  isOpen,
  onClose,
  onOpenMenuEditor,
  onOpenOrders,
  onOpenPreview,
  onOpenSettings,
  onOpenGuide,
  onLogout,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
    <View style={styles.modalRoot}>
      <View style={styles.overlayRoot} pointerEvents="box-none">
        <Animated.View style={[styles.menuBackdrop, { opacity: menuBackdropOpacity }]} />
        <Pressable style={StyleSheet.absoluteFillObject} onPress={onClose} />
      </View>

      <Animated.View
        style={[
          styles.sideDrawer,
          { width: Math.min(width * 0.84, 320), transform: [{ translateX: sideMenuAnim }] },
        ]}
      >
        <View style={[styles.drawerHeader, { paddingTop: insets.top + 52 }]}>
          <TouchableOpacity
            hitSlop={5}
            style={styles.closeButton}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t("Закрыть меню")}
          >
            <Ionicons name="close" size={15} color={colors.textMuted} style={styles.closeButtonText} />
          </TouchableOpacity>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>
              {((name || phone || 'R')
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join('') || 'R')
                .toUpperCase()}
            </Text>
          </View>
          <Text style={styles.drName}>{name || t("Заведение")}</Text>
          {phone ? <Text style={styles.drPhone}>{phone ? formatPhoneInput(phone) : ''}</Text> : null}
          <View style={styles.statusPill}>
            <StatusDot label={isOpen ? t("Открыто") : t("Закрыто")} tone={isOpen ? 'ok' : 'off'} />
          </View>
        </View>

        <View style={styles.drawerBody}>
          {(
            [
              ['home-outline', 'Главная', onClose],
              ['receipt-outline', 'Заказы', onOpenOrders],
              ['grid-outline', 'Меню', onOpenMenuEditor],
              ['eye-outline', 'Как видит клиент', onOpenPreview],
              ['settings-outline', 'Настройки', onOpenSettings],
              ['help-circle-outline', t("Как пользоваться"), onOpenGuide],
            ] as const
          ).map(([icon, label, onPress]) => (
            <TouchableOpacity key={label} style={styles.drawerItem} onPress={onPress} accessibilityRole="button">
              <Ionicons name={icon} size={22} color={colors.sheetTextSecondary} style={styles.drawerIcon} />
              <Text style={styles.drawerText}>{label}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={[styles.drawerItem, styles.logoutItem]} onPress={onLogout} accessibilityRole="button">
            <Ionicons name="log-out-outline" size={22} color={colors.dangerTextStrong} style={styles.drawerIcon} />
            <Text style={[styles.drawerText, styles.logoutText]}>{t("Выйти")}</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
    </Modal>
  );
};

const styles = themed(() => StyleSheet.create({
  modalRoot: {
    flex: 1,
  },
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    elevation: 999,
  },
  menuBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)', zIndex: 900 },
  sideDrawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.sheet,
    zIndex: 1000,
    elevation: 1000,
    borderRightWidth: 1,
    borderColor: colors.sheetBorder,
    borderTopRightRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
  },
  drawerHeader: {
    backgroundColor: colors.sheetCard,
    padding: 24,
  },
  closeButton: {
    position: 'absolute',
    top: 22,
    right: 22,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sheetRaised,
    zIndex: 2,
  },
  closeButtonText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '900',
  },
  avatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.foodSurface,
    borderWidth: 1,
    borderColor: colors.foodBorder,
    marginBottom: 14,
  },
  avatarText: {
    color: colors.foodTextSoft,
    fontSize: 22,
    fontWeight: '900',
  },
  drName: { color: colors.text, fontSize: 22, fontWeight: '900' },
  drPhone: { color: colors.sheetTextSecondary, fontSize: 15, marginTop: 4 },
  statusPill: {
    alignSelf: 'flex-start',
    marginTop: 14,
  },
  drawerBody: { padding: 20 },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: colors.sheetCard,
  },
  drawerIcon: { width: 24, textAlign: 'center' },
  drawerText: { color: colors.textMuted, fontSize: 17, fontWeight: '500' },
  logoutItem: { marginTop: 16 },
  logoutText: { color: colors.dangerText },
}));
