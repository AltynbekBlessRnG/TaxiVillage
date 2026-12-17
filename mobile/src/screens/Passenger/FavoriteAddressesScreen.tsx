import React, { useCallback, useEffect, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { ServiceScreen } from '../../components/ServiceScreen';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import {
  formatGooglePredictionAddress,
  getGooglePlaceDetails,
  placeIdForPoint,
  searchGooglePlaces,
} from '../../utils/googleMaps';
import { searchPlaces } from '../../api/places';
import { showAlert } from '../../components/AppAlert';
import { Ionicons } from '@expo/vector-icons';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'FavoriteAddresses'>;

interface FavoriteAddress {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
}

interface GooglePlacePrediction {
  place_id: string;
  description: string;
  structured_formatting?: {
    main_text?: string;
    secondary_text?: string;
  };
}

const PRESET_NAMES = ['Дом', 'Работа', 'Спортзал', 'Университет', 'Магазин'];

const hasValidCoordinates = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);

export const FavoriteAddressesScreen: React.FC<Props> = ({ navigation }) => {
  const [addresses, setAddresses] = useState<FavoriteAddress[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingAddress, setEditingAddress] = useState<FavoriteAddress | null>(null);
  const [formData, setFormData] = useState({ name: '', address: '', lat: 0, lng: 0 });
  const [loading, setLoading] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<GooglePlacePrediction[]>([]);

  const loadAddresses = useCallback(async () => {
    try {
      const response = await apiClient.get('/favorite-addresses');
      setAddresses(response.data);
    } catch {
      setAddresses([]);
    }
  }, []);

  useEffect(() => {
    loadAddresses().catch(() => {});
  }, [loadAddresses]);

  useEffect(() => {
    if (!showModal) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    const query = formData.address.trim();
    if (query.length < 3) {
      setSearchResults([]);
      return;
    }

    const timeoutId = setTimeout(async () => {
      setSearchLoading(true);
      try {
        // The village directory first ("больница", "базар"), then addresses.
        const [local, addresses] = await Promise.all([
          searchPlaces(query),
          searchGooglePlaces(query).catch(() => [] as GooglePlacePrediction[]),
        ]);
        setSearchResults([
          ...local.slice(0, 5).map((place) => ({
            description: place.name,
            place_id: placeIdForPoint(place.lat, place.lng),
            structured_formatting: {
              main_text: place.name,
              secondary_text: place.categoryLabel || undefined,
            },
          })),
          ...addresses,
        ]);
      } catch {
        setSearchResults([]);
      } finally {
        setSearchLoading(false);
      }
    }, 350);

    return () => clearTimeout(timeoutId);
  }, [formData.address, showModal]);

  const resetModal = () => {
    setShowModal(false);
    setEditingAddress(null);
    setFormData({ name: '', address: '', lat: 0, lng: 0 });
    setSearchResults([]);
    setSearchLoading(false);
  };

  const handleSave = async () => {
    if (!formData.name.trim() || !formData.address.trim()) {
      showAlert(t("Ошибка"), t("Заполните название и адрес"));
      return;
    }

    if (!hasValidCoordinates(formData.lat, formData.lng)) {
      showAlert(t("Нужна точка"), t("Выберите адрес из подсказок. Сохранять адрес без координат нельзя."));
      return;
    }

    setLoading(true);
    try {
      if (editingAddress) {
        await apiClient.patch(`/favorite-addresses/${editingAddress.id}`, formData);
      } else {
        await apiClient.post('/favorite-addresses', formData);
      }

      resetModal();
      await loadAddresses();
    } catch (error: any) {
      showAlert(t("Ошибка"), error.response?.data?.message || t("Не удалось сохранить адрес"));
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (address: FavoriteAddress) => {
    setEditingAddress(address);
    setFormData({
      name: address.name,
      address: address.address,
      lat: address.lat,
      lng: address.lng,
    });
    setShowModal(true);
  };

  const handleDelete = (address: FavoriteAddress) => {
    showAlert(t("Удаление адреса"), t("Удалить адрес \"{0}\"?", [address.name]), [
      { text: t("Отмена"), style: 'cancel' },
      {
        text: t("Удалить"),
        style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.delete(`/favorite-addresses/${address.id}`);
            await loadAddresses();
          } catch {
            showAlert(t("Ошибка"), t("Не удалось удалить адрес"));
          }
        },
      },
    ]);
  };

  const handleSelectAddress = (address: FavoriteAddress) => {
    navigation.navigate('PassengerHome', {
      selectedAddress: {
        address: address.address,
        lat: address.lat,
        lng: address.lng,
      },
    });
  };

  const openModal = () => {
    setEditingAddress(null);
    setFormData({ name: '', address: '', lat: 0, lng: 0 });
    setShowModal(true);
  };

  const handleAddressInputChange = (text: string) => {
    setFormData((current) => ({
      ...current,
      address: text,
      lat: 0,
      lng: 0,
    }));
  };

  const handleSuggestionPress = async (prediction: GooglePlacePrediction) => {
    setSearchLoading(true);
    try {
      const location = await getGooglePlaceDetails(prediction.place_id);
      setFormData((current) => ({
        ...current,
        address: formatGooglePredictionAddress(prediction),
        lat: location.lat,
        lng: location.lng,
      }));
      setSearchResults([]);
    } catch {
      showAlert(t("Ошибка"), t("Не удалось получить координаты адреса"));
    } finally {
      setSearchLoading(false);
    }
  };

  const iconOf = (name: string): keyof typeof Ionicons.glyphMap =>
    /дом/i.test(name) ? 'home-outline' : /работ/i.test(name) ? 'briefcase-outline' : 'location-outline';

  return (
    <ServiceScreen
      asSheet
      accentColor={colors.accent}
      title={t("Мои адреса")}
      footer={
        <TouchableOpacity style={styles.addFooter} onPress={openModal} accessibilityRole="button">
          <Ionicons name="add" size={22} color={colors.textInverse} />
          <Text style={styles.addFooterText}>{t("Добавить адрес")}</Text>
        </TouchableOpacity>
      }
    >
      {addresses.length === 0 ? (
        <View style={[styles.card, styles.empty]}>
          <Ionicons name="location-outline" size={30} color={colors.sheetTextSecondary} />
          <Text style={styles.emptyText}>{t("Адресов пока нет")}</Text>
          <Text style={styles.emptySubtext}>{t("Дом, работа — чтобы заказывать в одно касание.")}</Text>
        </View>
      ) : (
        <View style={styles.card}>
          {addresses.map((address, index) => (
            <View key={address.id} style={[styles.row, index > 0 && styles.divider]}>
              <TouchableOpacity
                style={styles.rowMain}
                onPress={() => handleSelectAddress(address)}
                accessibilityRole="button"
                accessibilityLabel={t("Ехать: {0}, {1}", [address.name, address.address])}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name={iconOf(address.name)} size={20} color={colors.text} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.addressName} numberOfLines={1}>{address.name}</Text>
                  <Text style={styles.addressText} numberOfLines={1}>{address.address}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconButton}
                onPress={() => handleEdit(address)}
                accessibilityRole="button"
                accessibilityLabel={t("Изменить адрес {0}", [address.name])}
              >
                <Ionicons name="pencil-outline" size={18} color={colors.sheetTextSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconButton}
                onPress={() => handleDelete(address)}
                accessibilityRole="button"
                accessibilityLabel={t("Удалить адрес {0}", [address.name])}
              >
                <Ionicons name="trash-outline" size={18} color={colors.sheetTextSecondary} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
      {addresses.length > 0 ? (
        <Text style={styles.hint}>{t("Нажмите на адрес, чтобы поехать туда.")}</Text>
      ) : null}

      <Modal visible={showModal} transparent animationType="fade" onRequestClose={resetModal}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            style={styles.modalAvoiding}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
          >
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>{editingAddress ? t("Редактировать адрес") : t("Добавить адрес")}</Text>
              <Text style={styles.presetLabel}>{t("Быстрый выбор")}</Text>
              <View style={styles.presetButtons}>
                {PRESET_NAMES.map((preset) => (
                  <TouchableOpacity
                    key={preset}
                    // The name is the person's own text, saved in their language.
                    style={[styles.presetButton, formData.name === t(preset) && styles.presetButtonActive]}
                    onPress={() => setFormData((current) => ({ ...current, name: t(preset) }))}
                  >
                    <Text style={[styles.presetButtonText, formData.name === t(preset) && styles.presetButtonTextActive]}>{t(preset)}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={styles.input}
                placeholder={t("Название")}
                placeholderTextColor={colors.textTertiary}
                value={formData.name}
                onChangeText={(text) => setFormData((current) => ({ ...current, name: text }))}
              />
              <TextInput
                style={styles.input}
                placeholder={t("Найдите адрес")}
                placeholderTextColor={colors.textTertiary}
                value={formData.address}
                onChangeText={handleAddressInputChange}
              />

              <View style={styles.coordinateHint}>
                <Text style={styles.coordinateHintText}>
                  {hasValidCoordinates(formData.lat, formData.lng)
                    ? t("Точка выбрана. Адрес можно сохранять.")
                    : t("Сначала выберите адрес из подсказок ниже.")}
                </Text>
              </View>

              {searchLoading ? (
                <View style={styles.searchLoading}>
                  <ActivityIndicator color={colors.text} size="small" />
                  <Text style={styles.searchLoadingText}>{t("Ищем адрес...")}</Text>
                </View>
              ) : null}

              {searchResults.length > 0 ? (
                <FlatList
                  data={searchResults}
                  keyExtractor={(item) => item.place_id}
                  style={styles.suggestionsList}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => (
                    <TouchableOpacity style={styles.suggestionItem} onPress={() => void handleSuggestionPress(item)}>
                      <Text style={styles.suggestionTitle}>
                        {item.structured_formatting?.main_text || item.description}
                      </Text>
                      {item.structured_formatting?.secondary_text ? (
                        <Text style={styles.suggestionSubtitle}>{item.structured_formatting.secondary_text}</Text>
                      ) : null}
                    </TouchableOpacity>
                  )}
                />
              ) : null}

              <View style={styles.modalButtons}>
                <TouchableOpacity style={styles.cancelModalButton} onPress={resetModal}>
                  <Text style={styles.cancelModalButtonText}>{t("Отмена")}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveModalButton, loading && styles.saveModalButtonDisabled]}
                  onPress={handleSave}
                  disabled={loading}
                >
                  <Text style={styles.saveModalButtonText}>{loading ? t("Сохранение...") : t("Сохранить")}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </ServiceScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { color: colors.sheetTextSecondary, fontSize: 14, paddingHorizontal: 4 },
  addFooter: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFooterText: { color: colors.textInverse, fontSize: 16, fontWeight: '900' },
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  backButton: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  backButtonText: { color: colors.sheetTextSecondary, fontSize: 14, fontWeight: '600' },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  addButton: { backgroundColor: colors.surfaceInverse, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 },
  addButtonText: { color: colors.textInverse, fontSize: 14, fontWeight: '800' },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 20, paddingBottom: 28 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28 },
  emptyText: { fontSize: 16, fontWeight: '700', color: colors.text },
  emptySubtext: { fontSize: 14, color: colors.sheetTextSecondary, textAlign: 'center' },
  addressCard: {
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  addressContent: { flex: 1, paddingRight: 12 },
  addressName: { fontSize: 16, fontWeight: '800', color: colors.text },
  addressText: { fontSize: 14, color: colors.sheetTextSecondary, marginTop: 2 },
  addressActions: { flexDirection: 'row', gap: 8 },
  iconButton: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  deleteButton: { backgroundColor: colors.dangerSurface },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalAvoiding: { width: '100%' },
  modalContent: {
    backgroundColor: colors.sheetCard,
    padding: 24,
    borderRadius: 24,
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    maxHeight: '85%',
  },
  modalTitle: { fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: 18, textAlign: 'center' },
  presetLabel: { color: colors.sheetTextSecondary, fontSize: 13, marginBottom: 10 },
  presetButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  presetButton: { backgroundColor: colors.sheet, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  presetButtonActive: { backgroundColor: colors.surfaceRaised },
  presetButtonText: { fontSize: 12, color: colors.sheetTextSecondary, fontWeight: '600' },
  presetButtonTextActive: { color: colors.text },
  input: {
    backgroundColor: colors.sheet,
    color: colors.text,
    borderRadius: 16,
    padding: 16,
    fontSize: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    marginBottom: 12,
  },
  coordinateHint: {
    backgroundColor: colors.sheet,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    marginBottom: 12,
  },
  coordinateHintText: { color: colors.sheetTextSecondary, fontSize: 13, lineHeight: 18 },
  searchLoading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
  searchLoadingText: { color: colors.sheetTextSecondary, marginLeft: 8, fontSize: 13 },
  suggestionsList: {
    maxHeight: 220,
    backgroundColor: colors.sheet,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    marginBottom: 14,
  },
  suggestionItem: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.sheetBorder,
  },
  suggestionTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  suggestionSubtitle: { color: colors.sheetTextSecondary, fontSize: 12, marginTop: 4 },
  modalButtons: { flexDirection: 'row', gap: 12, marginTop: 10 },
  cancelModalButton: { flex: 1, backgroundColor: colors.surfaceRaised, paddingVertical: 14, borderRadius: 14, alignItems: 'center' },
  cancelModalButtonText: { fontSize: 16, fontWeight: '700', color: colors.sheetTextSecondary },
  saveModalButton: { flex: 1, backgroundColor: colors.surfaceInverse, paddingVertical: 14, borderRadius: 14, alignItems: 'center' },
  saveModalButtonDisabled: { opacity: 0.6 },
  saveModalButtonText: { fontSize: 16, fontWeight: '800', color: colors.textInverse },
}));
