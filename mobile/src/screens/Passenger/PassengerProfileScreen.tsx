import React, { useEffect, useMemo, useState } from 'react';
import { Text } from '../../theme/Typography';
import { ActivityIndicator, Image, Linking, StyleSheet, View } from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { ServiceScreen } from '../../components/ServiceScreen';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient, logout } from '../../api/client';
import { becomeDriver, fetchRoles, switchRole, type RolesInfo } from '../../api/roles';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { LegalLinks } from '../../components/LegalLinks';
import { ThemePicker } from '../../components/ThemePicker';
import { LanguagePicker } from '../../components/LanguagePicker';
import { resolveApiAssetUrl } from '../../utils/assets';
import { colors, themed } from '../../theme/colors';
import { formatPhoneInput } from '../../utils/phone';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'PassengerProfile'>;

type PassengerProfileData = {
  fullName: string;
  phone: string;
  avatarUrl?: string | null;
};

export const PassengerProfileScreen: React.FC<Props> = ({ navigation }) => {
  const [loading, setLoading] = useState(true);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [modal, setModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    primaryLabel?: string;
    secondaryLabel?: string;
    primaryVariant?: 'default' | 'danger';
    onPrimary?: (() => void | Promise<void>) | null;
    onSecondary?: (() => void | Promise<void>) | null;
  }>({
    visible: false,
    title: '',
    message: '',
  });
  const [profile, setProfile] = useState<PassengerProfileData>({
    fullName: 'Пользователь',
    phone: '',
    avatarUrl: null,
  });
  const [roles, setRoles] = useState<RolesInfo | null>(null);
  const [switchingRole, setSwitchingRole] = useState(false);

  useEffect(() => {
    // The role list is a separate call so a failure here only costs the role
    // card, not the whole profile screen.
    fetchRoles()
      .then(setRoles)
      .catch(() => setRoles(null));
  }, []);

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const res = await apiClient.get('/users/me');
        setProfile({
          fullName: res.data?.passenger?.fullName || res.data?.phone || 'Пользователь',
          phone: res.data?.phone || '',
          avatarUrl: res.data?.avatarUrl || null,
        });
      } catch {
        setProfile({
          fullName: 'Пользователь',
          phone: '',
          avatarUrl: null,
        });
      } finally {
        setLoading(false);
      }
    };

    loadProfile().catch(() => setLoading(false));
  }, []);

  const pickAndUploadAvatar = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== 'granted') {
        setModal({
          visible: true,
          title: t("Нужен доступ"),
          message: permission.canAskAgain
            ? t("Разрешите доступ к галерее, чтобы поставить фото профиля.")
            : t("Доступ к галерее отключён. Откройте настройки приложения и включите фото и видео."),
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });

      if (result.canceled || !result.assets[0]) {
        return;
      }

      setUploadingAvatar(true);
      const formData = new FormData();
      formData.append('file', {
        uri: result.assets[0].uri,
        type: 'image/jpeg',
        name: `avatar_${Date.now()}.jpg`,
      } as any);

      const response = await apiClient.post('/users/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setProfile((current) => ({
        ...current,
        avatarUrl: response.data?.url || null,
      }));
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось загрузить фото");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const runRoleChange = async (action: () => Promise<unknown>) => {
    try {
      setSwitchingRole(true);
      await action();
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось сменить роль");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      setSwitchingRole(false);
    }
  };

  const confirmBecomeDriver = () => {
    setModal({
      visible: true,
      title: t("Стать водителем?"),
      message:
        t("Профиль пассажира сохранится — переключаться между режимами можно в любой момент. Перед выходом на линию нужно будет заполнить данные об автомобиле."),
      primaryLabel: t("Стать водителем"),
      secondaryLabel: t("Отмена"),
      onPrimary: () => runRoleChange(() => becomeDriver(profile.fullName)),
    });
  };

  const confirmDeleteAccount = () => {
    setModal({
      visible: true,
      title: t("Удалить аккаунт?"),
      message: t("Аккаунт будет отключен, а личные данные очищены. Войти обратно с этим профилем уже не получится."),
      primaryLabel: deletingAccount ? t("Удаляем...") : t("Удалить"),
      secondaryLabel: t("Отмена"),
      primaryVariant: 'danger',
      onPrimary: async () => {
        try {
          setDeletingAccount(true);
          await apiClient.delete('/users/me');
          await logout();
          navigation.reset({
            index: 0,
            routes: [{ name: 'Login' }],
          });
        } catch (error: any) {
          const message = error?.response?.data?.message || t("Не удалось удалить аккаунт");
          setModal({
            visible: true,
            title: t("Ошибка"),
            message: Array.isArray(message) ? message.join(', ') : message,
          });
        } finally {
          setDeletingAccount(false);
        }
      },
      onSecondary: () => setModal({ visible: false, title: '', message: '' }),
    });
  };

  const initials = useMemo(() => {
    return (
      (profile.fullName || profile.phone || 'П')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || t("П")
    );
  }, [profile.fullName, profile.phone]);

  const avatarUri = useMemo(() => resolveApiAssetUrl(profile.avatarUrl), [profile.avatarUrl]);

  return (
    <ServiceScreen asSheet loading={loading} accentColor={colors.accent} title={t("Личный кабинет")}>
      <View style={[styles.card, styles.person]}>
        <TouchableOpacity
          onPress={() => pickAndUploadAvatar().catch(() => null)}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel={t("Изменить фото профиля")}
          accessibilityState={{ busy: uploadingAvatar }}
        >
          <View style={styles.avatar}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>{initials}</Text>
            )}
          </View>
          <View style={styles.avatarBadge}>
            {uploadingAvatar ? (
              <ActivityIndicator size="small" color={colors.onAccent} />
            ) : (
              <Ionicons name="camera" size={14} color={colors.onAccent} />
            )}
          </View>
        </TouchableOpacity>
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>{profile.fullName}</Text>
          <Text style={styles.sub}>{profile.phone ? formatPhoneInput(profile.phone) : t("Номер не указан")}</Text>
        </View>
      </View>

      <View style={[styles.card, styles.row]}>
        <Ionicons name="wallet-outline" size={22} color={colors.sheetTextSecondary} />
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>{t("Оплата")}</Text>
          <Text style={styles.sub}>{t("Наличными")}</Text>
        </View>
      </View>

      {roles ? (
        <View style={styles.card}>
          <View style={styles.roleHead}>
            <Ionicons name="car-outline" size={24} color={colors.accent} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>
                {roles.availableRoles.includes('DRIVER') ? t("Сейчас вы пассажир") : t("Хотите возить пассажиров?")}
              </Text>
              <Text style={styles.sub}>
                {roles.availableRoles.includes('DRIVER') ? t("Есть и профиль водителя") : t("На этом же номере")}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.accentButton, switchingRole && styles.dimmed]}
            onPress={
              roles.availableRoles.includes('DRIVER')
                ? () => runRoleChange(() => switchRole('DRIVER'))
                : confirmBecomeDriver
            }
            disabled={switchingRole}
            accessibilityRole="button"
          >
            <Text style={styles.accentButtonText}>
              {switchingRole
                ? t("Минуту…")
                : roles.availableRoles.includes('DRIVER')
                  ? t("Перейти в режим водителя")
                  : t("Стать водителем")}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <LanguagePicker />

      <ThemePicker />

      <LegalLinks />

      <TouchableOpacity
        style={styles.delete}
        onPress={confirmDeleteAccount}
        disabled={deletingAccount}
        accessibilityRole="button"
      >
        <Text style={styles.deleteText}>{deletingAccount ? t("Удаляем аккаунт…") : t("Удалить аккаунт")}</Text>
      </TouchableOpacity>

      <DarkAlertModal
        visible={modal.visible}
        title={modal.title}
        message={modal.message}
        primaryLabel={
          modal.primaryLabel || (modal.message.includes('настройки приложения') ? t("Открыть настройки") : undefined)
        }
        secondaryLabel={
          modal.secondaryLabel || (modal.message.includes('настройки приложения') ? t("Позже") : undefined)
        }
        primaryVariant={modal.primaryVariant}
        onPrimary={() => {
          const action = modal.onPrimary;
          const shouldOpenSettings = !action && modal.message.includes('настройки приложения');
          setModal({ visible: false, title: '', message: '' });
          if (action) {
            void action();
            return;
          }
          if (shouldOpenSettings) {
            Linking.openSettings().catch(() => null);
          }
        }}
        onSecondary={() => {
          const action = modal.onSecondary;
          setModal({ visible: false, title: '', message: '' });
          if (action) {
            void action();
          }
        }}
      />
    </ServiceScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.55 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 16,
    marginBottom: 12,
  },
  person: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { color: colors.textMuted, fontSize: 22, fontWeight: '900' },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: 20, fontWeight: '900' },
  sub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  roleHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  accentButton: {
    minHeight: 50,
    marginTop: 14,
    borderRadius: 18,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentButtonText: { color: colors.onAccent, fontSize: 16, fontWeight: '900' },
  delete: { alignSelf: 'flex-start', paddingVertical: 12, paddingHorizontal: 4 },
  deleteText: { color: colors.dangerTextStrong, fontSize: 15, fontWeight: '700' },
}));
