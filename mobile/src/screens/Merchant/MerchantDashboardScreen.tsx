import React, { useCallback, useEffect, useRef, useState } from 'react';
import { showGuideOnce } from '../GuideScreen';
import { Text, TextInput } from '../../theme/Typography';
import {
  ActivityIndicator,
  Animated,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { drawerTiming } from '../../theme/motion';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient, logout } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { LegalLinks } from '../../components/LegalLinks';
import { ThemePicker } from '../../components/ThemePicker';
import { LanguagePicker } from '../../components/LanguagePicker';
import { ServiceScreen } from '../../components/ServiceScreen';
import { MerchantSideDrawer } from './MerchantSideDrawer';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { resolveApiAssetUrl } from '../../utils/assets';
import { colors, themed } from '../../theme/colors';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { FadeInScreen } from '../../components/FadeInScreen';
import { plural } from '../../utils/plural';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'MerchantDashboard'>;

type MerchantModalState = {
  visible: boolean;
  title: string;
  message: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  onPrimary?: () => void;
  onSecondary?: () => void;
};

export const MerchantDashboardScreen: React.FC<Props & { settingsMode?: boolean }> = ({ navigation, settingsMode = false }) => {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [name, setName] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [address, setAddress] = useState('');
  const [etaMinutes, setEtaMinutes] = useState('');
  const [minOrder, setMinOrder] = useState('');
  const [deliveryFee, setDeliveryFee] = useState('700');
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState('8');
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('23:00');
  const [isOpen, setIsOpen] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [modal, setModal] = useState<MerchantModalState>({
    visible: false,
    title: '',
    message: '',
  });
  const sideMenuAnim = useRef(new Animated.Value(-320)).current;
  const reduceMotion = useReduceMotion();
  const menuBackdropOpacity = useRef(new Animated.Value(0)).current;

  const closeModal = () =>
    setModal({
      visible: false,
      title: '',
      message: '',
    });

  const openModal = (next: Omit<MerchantModalState, 'visible'>) =>
    setModal({
      visible: true,
      ...next,
    });

  const coverUri = resolveApiAssetUrl(coverImageUrl);

  const loadProfile = useCallback(() => {
    apiClient
      .get('/merchants/profile/me')
      .then((response) => {
        const next = response.data;
        setProfile(next);
        setName(next?.name || '');
        setCuisine(next?.cuisine || '');
        setDescription(next?.description || '');
        setCoverImageUrl(next?.coverImageUrl || '');
        setWhatsAppPhone(next?.whatsAppPhone || '');
        setContactPhone(next?.contactPhone || next?.user?.phone || '');
        setAddress(next?.address || '');
        setEtaMinutes(next?.etaMinutes ? String(next.etaMinutes) : '');
        setMinOrder(next?.minOrder ? String(Math.round(Number(next.minOrder))) : '');
        setDeliveryFee(
          next?.deliveryFee != null ? String(Math.round(Number(next.deliveryFee))) : '700',
        );
        setDeliveryRadiusKm(
          next?.deliveryRadiusKm != null ? String(next.deliveryRadiusKm) : '8',
        );
        const firstWindow = next?.openingHours?.mon?.[0];
        setOpenTime(firstWindow?.open || '09:00');
        setCloseTime(firstWindow?.close || '23:00');
        setIsOpen(Boolean(next?.isOpen));
      })
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile]),
  );

  // The first time here in this role, walk the person through the app.
  useEffect(() => {
    if (!settingsMode) void showGuideOnce((screen, params) => navigation.navigate(screen, params), 'MERCHANT');
  }, [navigation, settingsMode]);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(sideMenuAnim, drawerTiming(isMenuOpen, reduceMotion, isMenuOpen ? 0 : -320)),
      Animated.timing(menuBackdropOpacity, drawerTiming(isMenuOpen, reduceMotion, isMenuOpen ? 1 : 0)),
    ]).start();
  }, [isMenuOpen, reduceMotion, sideMenuAnim, menuBackdropOpacity]);

  const pickAndUploadCover = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== 'granted') {
        openModal({
          title: t("Нужен доступ"),
          message: t("Разрешите доступ к галерее, чтобы загрузить фото заведения."),
          primaryLabel: t("Понятно"),
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [16, 10],
        quality: 0.85,
      });

      if (result.canceled || !result.assets[0]) {
        return;
      }

      setUploadingCover(true);
      const formData = new FormData();
      formData.append('file', {
        uri: result.assets[0].uri,
        type: 'image/jpeg',
        name: `merchant_cover_${Date.now()}.jpg`,
      } as any);

      const response = await apiClient.post('/merchants/profile/cover-image', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setCoverImageUrl(response.data.url);
    } catch (error: any) {
      openModal({
        title: t("Ошибка"),
        message: error?.response?.data?.message || t("Не удалось загрузить фото заведения"),
        primaryLabel: t("Понятно"),
      });
    } finally {
      setUploadingCover(false);
    }
  }, []);

  const saveProfile = async () => {
    if (!name.trim()) {
      openModal({
        title: t("Нужно название"),
        message: t("Укажите название заведения."),
        primaryLabel: t("Понятно"),
      });
      return;
    }

    try {
      setSaving(true);
      const dailyWindow = [{ open: openTime.trim(), close: closeTime.trim() }];
      await apiClient.patch('/merchants/profile/me', {
        name: name.trim(),
        cuisine: cuisine.trim() || undefined,
        description: description.trim() || undefined,
        coverImageUrl: coverImageUrl.trim() || undefined,
        whatsAppPhone: whatsAppPhone.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        address: address.trim() || undefined,
        etaMinutes: etaMinutes.trim() ? Number(etaMinutes) : undefined,
        minOrder: minOrder.trim() ? Number(minOrder) : undefined,
        deliveryFee: deliveryFee.trim() ? Number(deliveryFee) : undefined,
        deliveryRadiusKm: deliveryRadiusKm.trim()
          ? Number(deliveryRadiusKm)
          : undefined,
        openingHours: {
          mon: dailyWindow,
          tue: dailyWindow,
          wed: dailyWindow,
          thu: dailyWindow,
          fri: dailyWindow,
          sat: dailyWindow,
          sun: dailyWindow,
        },
        isOpen,
      });
      await loadProfile();
      openModal({
        title: t("Готово"),
        message: t("Карточка заведения обновлена"),
        primaryLabel: t("Отлично"),
      });
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось сохранить профиль");
      openModal({
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
        primaryLabel: t("Понятно"),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigation.replace('Login');
  };

  const handleDeleteAccount = () => {
    openModal({
      title: t("Удалить аккаунт?"),
      message: t("Аккаунт заведения будет отключен, витрина закроется, а вход станет недоступен."),
      primaryLabel: deletingAccount ? t("Удаляем...") : t("Удалить"),
      secondaryLabel: t("Отмена"),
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
          openModal({
            title: t("Ошибка"),
            message: Array.isArray(message) ? message.join(', ') : message,
            primaryLabel: t("Понятно"),
          });
        } finally {
          setDeletingAccount(false);
        }
      },
      onSecondary: closeModal,
    });
  };

  const handleOpenPreview = () => {
    if (!profile?.id) {
      openModal({
        title: t("Пока недоступно"),
        message: t("Сначала сохрани карточку заведения."),
        primaryLabel: t("Понятно"),
      });
      return;
    }

    navigation.navigate('Restaurant', {
      restaurantId: profile.id,
      restaurantName: profile?.name || name.trim() || 'Ресторан',
    });
  };

  // The open/closed switch is the one thing a cook flips mid-shift: it
  // saves on its own instead of waiting for the settings form.
  const toggleOpen = async (next: boolean) => {
    setIsOpen(next);
    try {
      await apiClient.patch('/merchants/profile/me', { isOpen: next });
    } catch (error: any) {
      setIsOpen(!next);
      const message = error?.response?.data?.message || t("Не удалось переключить");
      openModal({
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : message,
        primaryLabel: t("Понятно"),
      });
    }
  };

  const modalView = (
    <DarkAlertModal
      visible={modal.visible}
      title={modal.title}
      message={modal.message}
      primaryLabel={modal.primaryLabel}
      secondaryLabel={modal.secondaryLabel}
      onPrimary={() => {
        const action = modal.onPrimary;
        if (action) {
          action();
          return;
        }
        closeModal();
      }}
      onSecondary={() => {
        const action = modal.onSecondary;
        if (action) {
          action();
          return;
        }
        closeModal();
      }}
    />
  );

  // The same picture passengers see on the restaurant card.
  const cover = (height: number, children?: React.ReactNode) => (
    <FoodCoverArt
      imageUrl={coverUri}
      seed={profile?.id || name || 'merchant'}
      hints={[cuisine, description, name]}
      emojiSize={Math.round(height * 0.7)}
      style={[styles.cover, { height }]}
      imageStyle={styles.coverImage}
    >
      {children}
    </FoodCoverArt>
  );

  if (settingsMode) {
    const field = (
      label: string,
      value: string,
      onChange: (next: string) => void,
      opts: { placeholder?: string; numeric?: boolean; phone?: boolean; multiline?: boolean } = {},
    ) => (
      <View style={styles.field}>
        <Text style={styles.label}>{label}</Text>
        <TextInput
          value={value}
          onChangeText={onChange}
          style={[styles.input, opts.multiline && styles.multiline]}
          placeholder={opts.placeholder}
          placeholderTextColor={colors.textTertiary}
          keyboardType={opts.numeric ? 'numeric' : opts.phone ? 'phone-pad' : 'default'}
          multiline={opts.multiline}
          accessibilityLabel={label}
        />
      </View>
    );
    return (
      <FadeInScreen>
        <ServiceScreen
          accentColor={colors.food}
          title={t("Настройки")}
          loading={loading && !profile}
          onBack={() => navigation.goBack()}
          footer={
            <TouchableOpacity
              style={[styles.foodButton, saving && styles.dimmed]}
              disabled={saving}
              onPress={() => saveProfile().catch(() => null)}
              accessibilityRole="button"
            >
              <Text style={styles.foodButtonText}>{saving ? t("Сохраняем…") : t("Сохранить")}</Text>
            </TouchableOpacity>
          }
        >
          {cover(
            110,
            <TouchableOpacity
              style={styles.coverButton}
              onPress={() => pickAndUploadCover().catch(() => null)}
              disabled={uploadingCover}
              accessibilityRole="button"
              accessibilityLabel={t("Сменить обложку")}
            >
              {uploadingCover ? (
                <ActivityIndicator size="small" color={colors.text} />
              ) : (
                <Ionicons name="camera-outline" size={18} color={colors.text} />
              )}
              <Text style={styles.coverButtonText}>{t("Обложка")}</Text>
            </TouchableOpacity>,
          )}
          {field(t("Название"), name, setName, { placeholder: t("Как видят клиенты") })}
          {field(t("Кухня"), cuisine, setCuisine, { placeholder: t("Домашняя кухня") })}
          {field(t("Описание"), description, setDescription, { placeholder: t("Пара слов о заведении"), multiline: true })}
          {field(t("Адрес"), address, setAddress, { placeholder: t("Улица, дом") })}
          <View style={styles.grid}>
            {field(t("Телефон"), contactPhone, setContactPhone, { phone: true })}
            {field('WhatsApp', whatsAppPhone, setWhatsAppPhone, { placeholder: t("необязательно"), phone: true })}
          </View>
          <View style={styles.grid}>
            {field(t("Открыто с"), openTime, setOpenTime, { placeholder: '09:00' })}
            {field(t("До"), closeTime, setCloseTime, { placeholder: '23:00' })}
          </View>
          <View style={styles.grid}>
            {field(t("Готовим, мин"), etaMinutes, setEtaMinutes, { placeholder: '30', numeric: true })}
            {field(t("Мин. заказ, ₸"), minOrder, setMinOrder, { placeholder: t("нет"), numeric: true })}
          </View>
          <View style={styles.grid}>
            {field(t("Доставка, ₸"), deliveryFee, setDeliveryFee, { placeholder: '700', numeric: true })}
            {field(t("Радиус, км"), deliveryRadiusKm, setDeliveryRadiusKm, { placeholder: '8', numeric: true })}
          </View>
          <Text style={styles.note}>{t("Заказы приходят в раздел «Заказы» и push-уведомлениями.")}</Text>
          <TouchableOpacity
            style={styles.delete}
            onPress={handleDeleteAccount}
            disabled={deletingAccount}
            accessibilityRole="button"
          >
            <Text style={styles.deleteText}>{deletingAccount ? t("Удаляем аккаунт…") : t("Удалить аккаунт")}</Text>
          </TouchableOpacity>
          {modalView}
        </ServiceScreen>
      </FadeInScreen>
    );
  }

  const tiles: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; onPress: () => void }[] = [
    { icon: 'receipt-outline', title: t("Заказы"), sub: t("новые и в работе"), onPress: () => navigation.navigate('MerchantOrders') },
    { icon: 'grid-outline', title: t("Меню"), sub: t("категории и блюда"), onPress: () => navigation.navigate('MenuEditor') },
    { icon: 'eye-outline', title: t("Витрина"), sub: t("как видят"), onPress: handleOpenPreview },
  ];
  const completed = profile?.completedOrderCount || 0;
  const categories = profile?.menuCategories?.length || 0;

  return (
    <FadeInScreen>
    <SafeAreaView style={styles.container} edges={['top', 'right', 'bottom', 'left']}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.burgerBtn}
          onPress={() => setIsMenuOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t("Меню")}
        >
          <Ionicons name="menu" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle} numberOfLines={1}>{name.trim() || profile?.name || t("Заведение")}</Text>
        <View style={[styles.openPill, !isOpen && styles.closedPill]}>
          <Text style={[styles.openText, !isOpen && styles.closedText]}>{isOpen ? t("Открыт") : t("Закрыт")}</Text>
          <Switch
            value={isOpen}
            onValueChange={(next) => {
              toggleOpen(next).catch(() => null);
            }}
            accessibilityLabel={t("Заведение открыто")}
            trackColor={{ false: colors.dangerBorder, true: colors.success }}
            thumbColor={colors.white}
          />
        </View>
      </View>

      {loading && !profile ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.food} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {cover(
            150,
            <View style={styles.coverMeta}>
              <Text style={styles.coverMetaText}>{cuisine.trim() || t("Кухня")}</Text>
              <View style={styles.coverEta}>
                <Ionicons name="time-outline" size={15} color={colors.text} />
                <Text style={styles.coverMetaText}>{etaMinutes.trim() || profile?.etaMinutes || 35} {" "}{t("мин")}</Text>
              </View>
            </View>,
          )}

          <View style={styles.tiles}>
            {tiles.map((tile) => (
              <TouchableOpacity key={tile.title} style={styles.tile} onPress={tile.onPress} accessibilityRole="button">
                <Ionicons name={tile.icon} size={26} color={colors.foodText} />
                <View>
                  <Text style={styles.tileTitle}>{tile.title}</Text>
                  <Text style={styles.tileSub}>{tile.sub}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <View style={[styles.card, styles.stats]}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{completed}</Text>
              <Text style={styles.statLabel}>{t("выполнено")}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statValue}>{categories}</Text>
              <Text style={styles.statLabel}>{plural(categories, [t("категория"), t("категории"), t("категорий")])}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statValue}>{Math.round(Number(profile?.deliveryFee ?? deliveryFee) || 0)} ₸</Text>
              <Text style={styles.statLabel}>{t("доставка")}</Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.card, styles.row]}
            onPress={() => navigation.navigate('MerchantSettings')}
            accessibilityRole="button"
          >
            <Ionicons name="settings-outline" size={22} color={colors.sheetTextSecondary} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{t("Настройки заведения")}</Text>
              <Text style={styles.rowSub}>{t("Адрес, часы, доставка, обложка")}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
          </TouchableOpacity>

          <LanguagePicker />

          <ThemePicker />

          <LegalLinks />
        </ScrollView>
      )}

      <MerchantSideDrawer
        visible={isMenuOpen}
        sideMenuAnim={sideMenuAnim}
        menuBackdropOpacity={menuBackdropOpacity}
        name={name.trim() || profile?.name}
        phone={profile?.user?.phone || profile?.phone || whatsAppPhone}
        isOpen={isOpen}
        onClose={() => setIsMenuOpen(false)}
        onOpenMenuEditor={() => {
          setIsMenuOpen(false);
          navigation.navigate('MenuEditor');
        }}
        onOpenOrders={() => {
          setIsMenuOpen(false);
          navigation.navigate('MerchantOrders');
        }}
        onOpenPreview={() => {
          setIsMenuOpen(false);
          handleOpenPreview();
        }}
        onOpenSettings={() => {
          setIsMenuOpen(false);
          navigation.navigate('MerchantSettings');
        }}
        onOpenGuide={() => {
          setIsMenuOpen(false);
          navigation.navigate('Guide', { role: 'MERCHANT' });
        }}
        onLogout={() => {
          setIsMenuOpen(false);
          void handleLogout();
        }}
      />
      {modalView}
    </SafeAreaView>
    </FadeInScreen>
  );
};

type SettingsProps = NativeStackScreenProps<RootStackParamList, 'MerchantSettings'>;

/** The merchant's card, hours and delivery terms, out of the way of the daily screen. */
export const MerchantSettingsScreen: React.FC<SettingsProps> = (props) => (
  <MerchantDashboardScreen {...(props as unknown as Props)} settingsMode />
);

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.55 },
  container: { flex: 1, backgroundColor: colors.sheet },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  burgerBtn: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { flex: 1, color: colors.text, fontSize: 24, fontWeight: '900' },
  openPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingLeft: 14,
    paddingRight: 4,
    borderRadius: 22,
    backgroundColor: colors.successSurface,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  closedPill: { backgroundColor: colors.dangerSurface, borderColor: colors.dangerBorder },
  openText: { color: colors.successText, fontSize: 15, fontWeight: '800' },
  closedText: { color: colors.dangerText },
  content: { paddingHorizontal: 20, paddingBottom: 32 },
  cover: { borderRadius: 24, overflow: 'hidden', marginBottom: 12, justifyContent: 'flex-end' },
  coverImage: { borderRadius: 24 },
  coverMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(16,17,20,0.72)',
  },
  coverEta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  coverMetaText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  coverButton: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(16,17,20,0.82)',
  },
  coverButtonText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  tiles: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  tile: {
    flex: 1,
    minHeight: 112,
    gap: 10,
    padding: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    justifyContent: 'space-between',
  },
  tileTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  tileSub: { color: colors.sheetTextSecondary, fontSize: 13, marginTop: 2 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    marginBottom: 12,
  },
  stats: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '900' },
  statLabel: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  statDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.sheetBorder },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 64 },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  rowSub: { color: colors.sheetTextSecondary, fontSize: 14, marginTop: 2 },
  field: { flex: 1, marginBottom: 10 },
  grid: { flexDirection: 'row', gap: 10 },
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600', marginBottom: 6, marginLeft: 4 },
  input: {
    minHeight: 54,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  multiline: { minHeight: 76, paddingTop: 14, textAlignVertical: 'top' },
  note: { color: colors.sheetTextSecondary, fontSize: 13, lineHeight: 18, marginTop: 4, paddingHorizontal: 4 },
  delete: { alignSelf: 'flex-start', paddingVertical: 14, paddingHorizontal: 4 },
  deleteText: { color: colors.dangerTextStrong, fontSize: 15, fontWeight: '700' },
  foodButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.food,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodButtonText: { color: colors.onFood, fontSize: 16, fontWeight: '900' },
}));
