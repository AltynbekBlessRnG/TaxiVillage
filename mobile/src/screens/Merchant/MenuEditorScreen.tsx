import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TouchableOpacity } from '../../components/Touchable';
import * as ImagePicker from 'expo-image-picker';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { ServiceScreen } from '../../components/ServiceScreen';
import { resolveApiAssetUrl } from '../../utils/assets';
import { showAlert } from '../../components/AppAlert';
import { colors, themed } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'MenuEditor'>;

export const MenuEditorScreen: React.FC<Props> = ({ navigation }) => {
  const [merchant, setMerchant] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [savingCategoryId, setSavingCategoryId] = useState<string | null>(null);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [reorderingCategoryId, setReorderingCategoryId] = useState<string | null>(null);
  const [creatingItem, setCreatingItem] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [reorderingItemId, setReorderingItemId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [dishOpen, setDishOpen] = useState(false);
  const [categorySheet, setCategorySheet] = useState<'new' | 'edit' | null>(null);
  const insets = useSafeAreaInsets();

  const loadProfile = useCallback(async () => {
    try {
      const response = await apiClient.get('/merchants/profile/me');
      setMerchant(response.data);
      if (!selectedCategoryId && response.data?.menuCategories?.length) {
        setSelectedCategoryId(response.data.menuCategories[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedCategoryId]);

  useFocusEffect(
    useCallback(() => {
      loadProfile().catch(() => null);
    }, [loadProfile]),
  );

  const selectedCategory = useMemo(
    () => merchant?.menuCategories?.find((category: any) => category.id === selectedCategoryId) ?? null,
    [merchant, selectedCategoryId],
  );

  const createCategory = async () => {
    if (!categoryName.trim()) {
      showAlert(t("Нужна категория"), t("Укажите название категории меню."));
      return;
    }

    try {
      setCreatingCategory(true);
      const response = await apiClient.post('/merchants/menu/categories', { name: categoryName.trim() });
      setCategoryName('');
      setSelectedCategoryId(response.data.id);
      setCategorySheet(null);
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось создать категорию"));
    } finally {
      setCreatingCategory(false);
    }
  };

  const startEditingCategory = (category: any) => {
    setEditingCategoryId(category.id);
    setEditingCategoryName(category.name || '');
  };

  const cancelEditingCategory = () => {
    setEditingCategoryId(null);
    setEditingCategoryName('');
  };

  const saveCategory = async () => {
    if (!editingCategoryId || !editingCategoryName.trim()) {
      showAlert(t("Нужна категория"), t("Укажите новое название категории."));
      return;
    }

    try {
      setSavingCategoryId(editingCategoryId);
      await apiClient.patch(`/merchants/menu/categories/${editingCategoryId}`, {
        name: editingCategoryName.trim(),
      });
      cancelEditingCategory();
      setCategorySheet(null);
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось обновить категорию"));
    } finally {
      setSavingCategoryId(null);
    }
  };

  const deleteCategory = async (categoryId: string) => {
    try {
      setDeletingCategoryId(categoryId);
      await apiClient.delete(`/merchants/menu/categories/${categoryId}`);
      if (editingCategoryId === categoryId) {
        cancelEditingCategory();
      }
      if (selectedCategoryId === categoryId) {
        setSelectedCategoryId(null);
      }
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось удалить категорию"));
    } finally {
      setDeletingCategoryId(null);
    }
  };

  const reorderCategory = async (categoryId: string, direction: 'up' | 'down') => {
    try {
      setReorderingCategoryId(categoryId);
      await apiClient.post(`/merchants/menu/categories/${categoryId}/reorder`, { direction });
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось изменить порядок категории"));
    } finally {
      setReorderingCategoryId(null);
    }
  };

  const pickAndUploadItemImage = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== 'granted') {
        showAlert(t("Нужен доступ"), t("Разрешите доступ к галерее, чтобы загрузить фото блюда."));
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

      setUploadingImage(true);
      const formData = new FormData();
      formData.append('file', {
        uri: result.assets[0].uri,
        type: 'image/jpeg',
        name: `menu_item_${Date.now()}.jpg`,
      } as any);

      const response = await apiClient.post('/merchants/menu/items/image', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setItemImageUrl(response.data.url);
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось загрузить фото блюда"));
    } finally {
      setUploadingImage(false);
    }
  };

  const createItem = async () => {
    if (!selectedCategoryId) {
      showAlert(t("Сначала категория"), t("Выберите категорию, в которую нужно добавить блюдо."));
      return;
    }

    if (!itemName.trim() || !itemPrice.trim()) {
      showAlert(t("Не хватает данных"), t("Укажите название и цену блюда."));
      return;
    }

    try {
      setCreatingItem(true);
      if (editingItemId) {
        await apiClient.patch(`/merchants/menu/items/${editingItemId}`, {
          categoryId: selectedCategoryId,
          name: itemName.trim(),
          description: itemDescription.trim() || undefined,
          price: Number(itemPrice),
          imageUrl: itemImageUrl || undefined,
        });
      } else {
        await apiClient.post('/merchants/menu/items', {
          categoryId: selectedCategoryId,
          name: itemName.trim(),
          description: itemDescription.trim() || undefined,
          price: Number(itemPrice),
          imageUrl: itemImageUrl || undefined,
        });
      }
      setItemName('');
      setItemDescription('');
      setItemPrice('');
      setItemImageUrl('');
      setEditingItemId(null);
      setDishOpen(false);
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось сохранить блюдо"));
    } finally {
      setCreatingItem(false);
    }
  };

  const startEditingItem = (item: any, categoryId: string) => {
    setEditingItemId(item.id);
    setSelectedCategoryId(categoryId);
    setItemName(item.name || '');
    setItemDescription(item.description || '');
    setItemPrice(item.price ? String(Math.round(Number(item.price))) : '');
    setItemImageUrl(item.imageUrl || '');
  };

  const resetItemForm = () => {
    setEditingItemId(null);
    setItemName('');
    setItemDescription('');
    setItemPrice('');
    setItemImageUrl('');
  };

  const deleteItem = async (itemId: string) => {
    try {
      setDeletingItemId(itemId);
      await apiClient.delete(`/merchants/menu/items/${itemId}`);
      if (editingItemId === itemId) {
        resetItemForm();
      }
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось удалить блюдо"));
    } finally {
      setDeletingItemId(null);
    }
  };

  const reorderItem = async (itemId: string, direction: 'up' | 'down') => {
    try {
      setReorderingItemId(itemId);
      await apiClient.post(`/merchants/menu/items/${itemId}/reorder`, { direction });
      await loadProfile();
    } catch (error: any) {
      showAlert(t("Ошибка"), error?.response?.data?.message || t("Не удалось изменить порядок блюда"));
    } finally {
      setReorderingItemId(null);
    }
  };

  const categories: any[] = merchant?.menuCategories ?? [];
  const items: any[] = selectedCategory?.items ?? [];

  const openNewDish = () => {
    if (!selectedCategoryId) {
      setCategorySheet('new');
      return;
    }
    resetItemForm();
    setDishOpen(true);
  };

  const confirmDeleteCategory = (category: any) =>
    showAlert(t("Удалить категорию?"), t("«{0}» и все блюда в ней исчезнут из меню.", [category.name]), [
      { text: t("Назад"), style: 'cancel' },
      { text: t("Удалить"), style: 'destructive', onPress: () => void deleteCategory(category.id) },
    ]);

  const confirmDeleteItem = (itemId: string, name: string) =>
    showAlert(t("Удалить блюдо?"), t("«{0}» пропадёт из меню.", [name]), [
      { text: t("Назад"), style: 'cancel' },
      {
        text: t("Удалить"),
        style: 'destructive',
        onPress: () => {
          setDishOpen(false);
          void deleteItem(itemId);
        },
      },
    ]);

  const editingItem = items.find((item) => item.id === editingItemId);
  const dishImage = resolveApiAssetUrl(itemImageUrl);

  return (
    <FadeInScreen>
    <ServiceScreen
      accentColor={colors.food}
      title={t("Меню")}
      loading={loading && !merchant}
      onBack={() => navigation.goBack()}
      footer={
        <TouchableOpacity style={styles.foodButton} onPress={openNewDish} accessibilityRole="button">
          <Ionicons name="add" size={22} color={colors.onFood} />
          <Text style={styles.foodButtonText}>{selectedCategoryId ? t("Добавить блюдо") : t("Добавить категорию")}</Text>
        </TouchableOpacity>
      }
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {categories.map((category) => {
          const on = category.id === selectedCategoryId;
          return (
            <TouchableOpacity
              key={category.id}
              style={[styles.tab, on && styles.tabOn]}
              onPress={() => setSelectedCategoryId(category.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.tabText, on && styles.tabTextOn]}>
                {category.name} <Text style={styles.tabCount}>{category.items?.length ?? 0}</Text>
              </Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          style={[styles.tab, styles.tabAdd]}
          onPress={() => {
            setCategoryName('');
            setCategorySheet('new');
          }}
          accessibilityRole="button"
          accessibilityLabel={t("Новая категория")}
        >
          <Ionicons name="add" size={20} color={colors.text} />
        </TouchableOpacity>
      </ScrollView>

      {selectedCategory ? (
        <View style={styles.categoryHead}>
          <Text style={styles.categoryTitle} numberOfLines={1}>{selectedCategory.name}</Text>
          <TouchableOpacity
            style={styles.round}
            onPress={() => {
              startEditingCategory(selectedCategory);
              setCategorySheet('edit');
            }}
            accessibilityRole="button"
            accessibilityLabel={t("Переименовать категорию")}
          >
            <Ionicons name="pencil-outline" size={18} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.round}
            onPress={() => confirmDeleteCategory(selectedCategory)}
            disabled={deletingCategoryId === selectedCategory.id}
            accessibilityRole="button"
            accessibilityLabel={t("Удалить категорию")}
          >
            <Ionicons name="trash-outline" size={18} color={colors.dangerTextStrong} />
          </TouchableOpacity>
        </View>
      ) : null}

      {categories.length === 0 ? (
        <View style={[styles.card, styles.empty]}>
          <Ionicons name="grid-outline" size={30} color={colors.sheetTextSecondary} />
          <Text style={styles.emptyText}>{t("Начните с категории: «Горячее», «Напитки»…")}</Text>
        </View>
      ) : items.length === 0 ? (
        <View style={[styles.card, styles.empty]}>
          <Ionicons name="restaurant-outline" size={30} color={colors.sheetTextSecondary} />
          <Text style={styles.emptyText}>{t("В этой категории пока нет блюд")}</Text>
        </View>
      ) : (
        <View style={[styles.card, styles.list]}>
          {items.map((item, index) => {
            const uri = resolveApiAssetUrl(item.imageUrl);
            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.dish, index > 0 && styles.divider]}
                onPress={() => {
                  startEditingItem(item, selectedCategoryId as string);
                  setDishOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t("Изменить: {0}", [item.name])}
              >
                {uri ? (
                  <Image source={{ uri }} style={styles.thumb} />
                ) : (
                  <View style={[styles.thumb, styles.thumbLetter]}>
                    <Text style={styles.thumbText}>{(item.name || '?').slice(0, 1).toUpperCase()}</Text>
                  </View>
                )}
                <View style={styles.flex}>
                  <Text style={styles.dishName} numberOfLines={1}>{item.name}</Text>
                  {item.description ? (
                    <Text style={styles.dishDesc} numberOfLines={1}>{item.description}</Text>
                  ) : null}
                  <Text style={styles.dishPrice}>{Math.round(Number(item.price || 0))} ₸</Text>
                </View>
                <Ionicons name="pencil-outline" size={18} color={colors.sheetTextSecondary} />
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* A dish, new or existing, in its own sheet. */}
      <Modal visible={dishOpen} transparent animationType="slide" onRequestClose={() => setDishOpen(false)}>
        <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={styles.dim} onPress={() => setDishOpen(false)} accessibilityLabel={t("Закрыть")} />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.grabber} />
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle} numberOfLines={1}>
                {editingItem ? editingItem.name : t("Новое блюдо")}
              </Text>
              <TouchableOpacity
                style={styles.round}
                onPress={() => setDishOpen(false)}
                accessibilityRole="button"
                accessibilityLabel={t("Закрыть")}
              >
                <Ionicons name="close" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              <View style={styles.photoRow}>
                {dishImage ? (
                  <Image source={{ uri: dishImage }} style={styles.photo} />
                ) : (
                  <View style={[styles.photo, styles.thumbLetter]}>
                    <Ionicons name="image-outline" size={28} color={colors.foodText} />
                  </View>
                )}
                <TouchableOpacity
                  style={styles.chip}
                  onPress={() => pickAndUploadItemImage().catch(() => null)}
                  disabled={uploadingImage}
                  accessibilityRole="button"
                >
                  {uploadingImage ? (
                    <ActivityIndicator size="small" color={colors.text} />
                  ) : (
                    <Ionicons name="camera-outline" size={18} color={colors.text} />
                  )}
                  <Text style={styles.chipText}>{dishImage ? t("Сменить фото") : t("Добавить фото")}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.label}>{t("Название")}</Text>
              <TextInput
                style={styles.input}
                value={itemName}
                onChangeText={setItemName}
                placeholder={t("Например, плов")}
                placeholderTextColor={colors.textTertiary}
              />
              <Text style={styles.label}>{t("Описание")}</Text>
              <TextInput
                style={[styles.input, styles.multiline]}
                value={itemDescription}
                onChangeText={setItemDescription}
                placeholder={t("Что внутри, вес, порция")}
                placeholderTextColor={colors.textTertiary}
                multiline
              />
              <View style={styles.grid}>
                <View style={styles.flex}>
                  <Text style={styles.label}>{t("Цена, ₸")}</Text>
                  <TextInput
                    style={styles.input}
                    value={itemPrice}
                    onChangeText={(value) => setItemPrice(value.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    placeholder="1800"
                    placeholderTextColor={colors.textTertiary}
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.label}>{t("Категория")}</Text>
                  <View style={[styles.input, styles.inputStatic]}>
                    <Text style={styles.inputText} numberOfLines={1}>{selectedCategory?.name || '—'}</Text>
                  </View>
                </View>
              </View>
              {editingItem ? (
                <>
                  <View style={styles.orderRow}>
                    <Text style={styles.orderLabel}>{t("Место в меню")}</Text>
                    <TouchableOpacity
                      style={styles.square}
                      onPress={() => void reorderItem(editingItem.id, 'up')}
                      disabled={reorderingItemId === editingItem.id}
                      accessibilityRole="button"
                      accessibilityLabel={t("Выше")}
                    >
                      <Ionicons name="arrow-up" size={18} color={colors.text} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.square}
                      onPress={() => void reorderItem(editingItem.id, 'down')}
                      disabled={reorderingItemId === editingItem.id}
                      accessibilityRole="button"
                      accessibilityLabel={t("Ниже")}
                    >
                      <Ionicons name="arrow-down" size={18} color={colors.text} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={styles.deleteLink}
                    onPress={() => confirmDeleteItem(editingItem.id, editingItem.name)}
                    disabled={deletingItemId === editingItem.id}
                    accessibilityRole="button"
                  >
                    <Text style={styles.deleteText}>{t("Удалить блюдо")}</Text>
                  </TouchableOpacity>
                </>
              ) : null}
            </ScrollView>
            <View style={styles.sheetFoot}>
              <TouchableOpacity
                style={[styles.foodButton, creatingItem && styles.dimmed]}
                onPress={() => createItem().catch(() => null)}
                disabled={creatingItem}
                accessibilityRole="button"
              >
                <Text style={styles.foodButtonText}>{creatingItem ? t("Сохраняем…") : t("Сохранить блюдо")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* A category: a name, and for an existing one, its place. */}
      <Modal
        visible={categorySheet !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setCategorySheet(null)}
      >
        <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={styles.dim} onPress={() => setCategorySheet(null)} accessibilityLabel={t("Закрыть")} />
          <View style={[styles.sheet, styles.sheetShort, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.grabber} />
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{categorySheet === 'edit' ? t("Категория") : t("Новая категория")}</Text>
              <TouchableOpacity
                style={styles.round}
                onPress={() => setCategorySheet(null)}
                accessibilityRole="button"
                accessibilityLabel={t("Закрыть")}
              >
                <Ionicons name="close" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={styles.sheetBody}>
              <Text style={styles.label}>{t("Название")}</Text>
              <TextInput
                style={styles.input}
                value={categorySheet === 'edit' ? editingCategoryName : categoryName}
                onChangeText={categorySheet === 'edit' ? setEditingCategoryName : setCategoryName}
                placeholder={t("Например, Горячее")}
                placeholderTextColor={colors.textTertiary}
                autoFocus
              />
              {categorySheet === 'edit' && editingCategoryId ? (
                <View style={styles.orderRow}>
                  <Text style={styles.orderLabel}>{t("Место в меню")}</Text>
                  <TouchableOpacity
                    style={styles.square}
                    onPress={() => void reorderCategory(editingCategoryId, 'up')}
                    disabled={reorderingCategoryId === editingCategoryId}
                    accessibilityRole="button"
                    accessibilityLabel={t("Левее")}
                  >
                    <Ionicons name="arrow-back" size={18} color={colors.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.square}
                    onPress={() => void reorderCategory(editingCategoryId, 'down')}
                    disabled={reorderingCategoryId === editingCategoryId}
                    accessibilityRole="button"
                    accessibilityLabel={t("Правее")}
                  >
                    <Ionicons name="arrow-forward" size={18} color={colors.text} />
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
            <View style={styles.sheetFoot}>
              <TouchableOpacity
                style={[styles.foodButton, (creatingCategory || savingCategoryId !== null) && styles.dimmed]}
                onPress={() => {
                  (categorySheet === 'edit' ? saveCategory() : createCategory()).catch(() => null);
                }}
                disabled={creatingCategory || savingCategoryId !== null}
                accessibilityRole="button"
              >
                <Text style={styles.foodButtonText}>
                  {creatingCategory || savingCategoryId !== null ? t("Сохраняем…") : t("Сохранить")}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.55 },
  tabs: { gap: 8, paddingBottom: 12 },
  tab: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabOn: { backgroundColor: colors.food, borderColor: colors.food },
  tabAdd: { width: 44, paddingHorizontal: 0 },
  tabText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  tabTextOn: { color: colors.onFood, fontWeight: '800' },
  tabCount: { opacity: 0.7, fontWeight: '600' },
  categoryHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  categoryTitle: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '900' },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    marginBottom: 12,
  },
  list: { paddingHorizontal: 14 },
  dish: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  thumb: { width: 56, height: 56, borderRadius: 14 },
  thumbLetter: { backgroundColor: colors.foodSurface, alignItems: 'center', justifyContent: 'center' },
  thumbText: { color: colors.foodText, fontSize: 20, fontWeight: '900' },
  dishName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  dishDesc: { color: colors.sheetTextSecondary, fontSize: 13, marginTop: 1 },
  dishPrice: { color: colors.foodText, fontSize: 15, fontWeight: '800', marginTop: 3 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 16 },
  emptyText: { color: colors.sheetTextSecondary, fontSize: 15, textAlign: 'center' },
  foodButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.food,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodButtonText: { color: colors.onFood, fontSize: 16, fontWeight: '900' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderTopWidth: 1,
    borderColor: colors.sheetEdge,
  },
  sheetShort: { maxHeight: '60%' },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.sheetGrabber,
    marginTop: 10,
    marginBottom: 10,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 6 },
  sheetTitle: { flex: 1, color: colors.text, fontSize: 24, fontWeight: '900' },
  sheetBody: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8 },
  sheetFoot: {
    paddingHorizontal: 20,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  photo: { width: 96, height: 96, borderRadius: 18 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
  },
  chipText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600', marginBottom: 6, marginLeft: 4 },
  input: {
    minHeight: 54,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    paddingHorizontal: 16,
    marginBottom: 12,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  inputStatic: { justifyContent: 'center' },
  inputText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  multiline: { minHeight: 76, paddingTop: 14, textAlignVertical: 'top' },
  grid: { flexDirection: 'row', gap: 10 },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    marginBottom: 6,
  },
  orderLabel: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  square: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteLink: { alignSelf: 'flex-start', paddingVertical: 12, paddingHorizontal: 4 },
  deleteText: { color: colors.dangerTextStrong, fontSize: 15, fontWeight: '700' },
}));
