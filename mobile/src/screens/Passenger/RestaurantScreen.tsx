import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { PrimaryButton, ServiceScreen } from '../../components/ServiceScreen';
import { openWhatsAppOrder } from '../../utils/foodWhatsapp';
import { resolveApiAssetUrl } from '../../utils/assets';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { colors } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'Restaurant'>;

type CartEntry = { menuItemId: string; name: string; price: string; qty: number };
type CategoryOffset = { id: string; y: number };
type MerchantModalState = {
  visible: boolean;
  title: string;
  message: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  primaryVariant?: 'default' | 'danger';
  onPrimary?: () => void;
  onSecondary?: () => void;
};

export const RestaurantScreen: React.FC<Props> = ({ navigation, route }) => {
  const { restaurantId, restaurantName } = route.params;
  const [loading, setLoading] = useState(true);
  const [merchant, setMerchant] = useState<any>(null);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [categoryOffsets, setCategoryOffsets] = useState<Record<string, number>>({});
  const [modal, setModal] = useState<MerchantModalState>({
    visible: false,
    title: '',
    message: '',
  });
  const scrollRef = useRef<ScrollView>(null);
  const isProgrammaticScrollRef = useRef(false);

  const closeModal = () =>
    setModal({
      visible: false,
      title: '',
      message: '',
    });

  const openModal = useCallback((next: Omit<MerchantModalState, 'visible'>) =>
    setModal({
      visible: true,
      ...next,
    }), []);

  const loadMerchant = useCallback(() => {
    setLoading(true);
    apiClient
      .get(`/merchants/${restaurantId}/menu`)
      .then((response) => setMerchant(response.data))
      .catch(() =>
        openModal({
          title: 'Ошибка',
          message: 'Не удалось загрузить меню',
          primaryLabel: 'Понятно',
        }),
      )
      .finally(() => setLoading(false));
  }, [openModal, restaurantId]);

  useEffect(() => {
    loadMerchant();
  }, [loadMerchant]);

  useFocusEffect(
    useCallback(() => {
      loadMerchant();
    }, [loadMerchant]),
  );

  const categories = useMemo(() => merchant?.menuCategories ?? [], [merchant?.menuCategories]);

  useEffect(() => {
    if (!selectedCategoryId && categories.length > 0) {
      setSelectedCategoryId(categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  const totalItems = useMemo(() => cart.reduce((sum, item) => sum + item.qty, 0), [cart]);
  const totalPrice = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.price) * item.qty, 0),
    [cart],
  );

  const addToCart = (item: any) => {
    setCart((current) => {
      const existing = current.find((entry) => entry.menuItemId === item.id);
      if (existing) {
        return current.map((entry) =>
          entry.menuItemId === item.id ? { ...entry, qty: entry.qty + 1 } : entry,
        );
      }

      return [
        ...current,
        {
          menuItemId: item.id,
          name: item.name,
          price: `${Math.round(Number(item.price))}`,
          qty: 1,
        },
      ];
    });
  };

  const removeFromCart = (itemId: string) => {
    setCart((current) => {
      const existing = current.find((entry) => entry.menuItemId === itemId);
      if (!existing) {
        return current;
      }

      if (existing.qty <= 1) {
        return current.filter((entry) => entry.menuItemId !== itemId);
      }

      return current.map((entry) =>
        entry.menuItemId === itemId ? { ...entry, qty: entry.qty - 1 } : entry,
      );
    });
  };

  const getItemQty = (itemId: string) => cart.find((item) => item.menuItemId === itemId)?.qty ?? 0;

  const handleCategoryPress = (categoryId: string) => {
    setSelectedCategoryId(categoryId);
    const targetY = categoryOffsets[categoryId];
    if (typeof targetY !== 'number') {
      return;
    }

    isProgrammaticScrollRef.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(targetY - 210, 0), animated: true });
    setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 450);
  };

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (isProgrammaticScrollRef.current || categories.length === 0) {
      return;
    }

    const y = event.nativeEvent.contentOffset.y + 220;
    const sorted: CategoryOffset[] = categories
      .map((category: any) => ({
        id: category.id,
        y: categoryOffsets[category.id] ?? Number.MAX_SAFE_INTEGER,
      }))
      .sort((a: CategoryOffset, b: CategoryOffset) => a.y - b.y);

    const current = sorted.reduce((found: string | null, category: CategoryOffset) => {
      if (category.y <= y) {
        return category.id;
      }
      return found;
    }, sorted[0]?.id ?? null);

    if (current && current !== selectedCategoryId) {
      setSelectedCategoryId(current);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.food} />
      </View>
    );
  }

  return (
    <FadeInScreen>
    <ServiceScreen
      accentColor={colors.food}
      eyebrow="Меню"
      title={restaurantName}
      subtitle=""
      backLabel="К заведениям"
      onBack={() => navigation.goBack()}
    >
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <FoodCoverArt
          imageUrl={resolveApiAssetUrl(merchant?.coverImageUrl)}
          seed={merchant?.id || restaurantId}
          hints={[merchant?.cuisine, merchant?.description, merchant?.name || restaurantName]}
          emojiSize={132}
          style={styles.hero}
          imageStyle={styles.heroImage}
        >
          <View style={styles.heroOverlay} />
          <View style={styles.heroMetaRow}>
            <View style={styles.heroMetaChip}>
              <Text style={styles.heroMetaChipText}>{merchant?.etaMinutes || 35} мин</Text>
            </View>
            <View style={styles.heroMetaChip}>
              <Text style={styles.heroMetaChipText}>★ {Number(merchant?.rating || 5).toFixed(1)}</Text>
            </View>
          </View>
          <View style={styles.heroContent}>
            <Text style={styles.heroTitle}>{merchant?.name || restaurantName}</Text>
            <Text style={styles.heroSubtitle} numberOfLines={1}>
              {merchant?.cuisine || 'Кухня'} • от {Math.round(Number(merchant?.minOrder || 0))} тг
            </Text>
          </View>
        </FoodCoverArt>

        <View style={styles.quickFactsRow}>
          <View style={styles.quickFactCard}>
            <Text style={styles.quickFactValue}>{categories.length}</Text>
            <Text style={styles.quickFactLabel}>категорий</Text>
          </View>
          <View style={styles.quickFactCard}>
            <Text style={styles.quickFactValue}>
              {categories.reduce((sum: number, category: any) => sum + (category.items?.length || 0), 0)}
            </Text>
            <Text style={styles.quickFactLabel}>блюд</Text>
          </View>
          <View style={styles.quickFactCard}>
            <Text style={styles.quickFactValue}>{Math.round(Number(merchant?.minOrder || 0))}</Text>
            <Text style={styles.quickFactLabel}>мин. чек</Text>
          </View>
        </View>

        <View style={styles.contactRow}>
          <View style={styles.contactInfo}>
            <Text style={styles.contactLabel}>Резервная связь с заведением</Text>
            <Text style={styles.contactValue}>
              {merchant?.whatsAppPhone || 'Номер пока не указан'}
            </Text>
          </View>
          {merchant?.whatsAppPhone ? (
            <TouchableOpacity
              style={styles.contactButton}
              onPress={async () => {
                const opened = await openWhatsAppOrder({
                  restaurantName: merchant?.name || restaurantName,
                  phone: merchant.whatsAppPhone,
                  items: [],
                  address: 'Уточню адрес позже',
                  total: 0,
                  comment: 'Здравствуйте! Хочу уточнить меню и оформить заказ.',
                });

                if (!opened) {
                  openModal({
                    title: 'WhatsApp недоступен',
                    message: `Напишите ресторану вручную: ${merchant.whatsAppPhone}`,
                    primaryLabel: 'Позвонить',
                    secondaryLabel: 'Позже',
                    onPrimary: () => {
                      closeModal();
                      Linking.openURL(`tel:${merchant.whatsAppPhone}`).catch(() => null);
                    },
                    onSecondary: closeModal,
                  });
                }
              }}
            >
              <Text style={styles.contactButtonText}>Написать в WhatsApp</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {categories.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRail}
            style={styles.categoryRailWrap}
          >
            {categories.map((category: any) => {
              const active = selectedCategoryId === category.id;
              return (
                <TouchableOpacity
                  key={category.id}
                  style={[styles.categoryTab, active && styles.categoryTabActive]}
                  onPress={() => handleCategoryPress(category.id)}
                >
                  <Text style={[styles.categoryTabText, active && styles.categoryTabTextActive]}>
                    {category.name}
                  </Text>
                  <Text style={[styles.categoryTabMeta, active && styles.categoryTabMetaActive]}>
                    {category.items?.length || 0}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}

        {categories.length === 0 ? (
          <View style={styles.emptyBlock}>
            <Text style={styles.emptyTitle}>Меню пока пустое</Text>
            <Text style={styles.emptyText}>
              У этого заведения еще нет опубликованных категорий и блюд.
            </Text>
          </View>
        ) : null}

        {categories.map((category: any) => (
          <View
            key={category.id}
            style={styles.section}
            onLayout={(event) => {
              const { y } = event.nativeEvent.layout;
              setCategoryOffsets((current) => ({
                ...current,
                [category.id]: y,
              }));
            }}
          >
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{category.name}</Text>
              <Text style={styles.sectionMeta}>{category.items?.length || 0} блюд</Text>
            </View>

            {category.items.map((item: any) => {
              const qty = getItemQty(item.id);
              return (
                <View key={item.id} style={styles.menuRow}>
                  <FoodCoverArt
                    imageUrl={resolveApiAssetUrl(item.imageUrl)}
                    seed={item.id}
                    hints={[item.name, item.description, merchant?.cuisine]}
                    emojiSize={38}
                    centered
                    style={styles.menuImage}
                    imageStyle={styles.menuImageInner}
                  />

                  <View style={styles.menuBody}>
                    <Text style={styles.menuName}>{item.name}</Text>
                    <Text style={styles.menuDescription} numberOfLines={1}>
                      {item.description || 'Без описания'}
                    </Text>
                    <View style={styles.menuBottomRow}>
                    <Text style={styles.menuPrice}>{Math.round(Number(item.price))} тг</Text>
                      <View style={styles.quantityActions}>
                        {qty > 0 ? (
                          <TouchableOpacity
                            hitSlop={3}
                            style={[styles.quantityButton, styles.quantityButtonGhost]}
                            onPress={() => removeFromCart(item.id)}
                            accessibilityRole="button"
                            accessibilityLabel={`Убрать одну порцию: ${item.name}`}
                          >
                            <Ionicons name="remove" size={18} color={colors.text} style={styles.quantityButtonGhostText} />
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                          hitSlop={3}
                          style={styles.quantityButton}
                          onPress={() => addToCart(item)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            qty > 0
                              ? `Добавить ещё: ${item.name}, в корзине ${qty}`
                              : `Добавить в корзину: ${item.name}`
                          }
                        >
                          {qty > 0 ? (
                            <Text style={styles.quantityButtonText}>{`+ ${qty}`}</Text>
                          ) : (
                            <Ionicons name="add" size={18} color={colors.foodTextSoft} />
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <PrimaryButton
        title={totalItems > 0 ? `Корзина • ${totalItems} • ${Math.round(totalPrice)} тг` : 'Корзина пуста'}
        onPress={() =>
          totalItems > 0
            ? navigation.navigate('Cart', {
                restaurantId,
                restaurantName,
                merchantWhatsAppPhone: merchant?.whatsAppPhone || null,
                items: cart,
              })
            : openModal({
                title: 'Корзина пуста',
                message: 'Сначала добавь хотя бы одно блюдо.',
                primaryLabel: 'Понятно',
              })
        }
      />

      <DarkAlertModal
        visible={modal.visible}
        title={modal.title}
        message={modal.message}
        primaryLabel={modal.primaryLabel}
        secondaryLabel={modal.secondaryLabel}
        primaryVariant={modal.primaryVariant}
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
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  hero: {
    minHeight: 214,
    borderRadius: 28,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    marginBottom: 16,
  },
  heroImage: {
    borderRadius: 28,
  },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(9,9,11,0.28)',
  },
  heroMetaRow: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroMetaChip: {
    backgroundColor: 'rgba(9,9,11,0.72)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  heroMetaChipText: {
    color: colors.foodTextSoft,
    fontSize: 11,
    fontWeight: '800',
  },
  heroContent: {
    padding: 20,
  },
  heroTitle: {
    color: colors.foodTextSoft,
    fontSize: 30,
    fontWeight: '900',
    marginBottom: 6,
  },
  heroSubtitle: {
    color: colors.foodTextSoft,
    fontSize: 13,
    fontWeight: '700',
  },
  quickFactsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  quickFactCard: {
    flex: 1,
    minHeight: 74,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickFactValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 4,
  },
  quickFactLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  categoryRailWrap: {
    marginBottom: 16,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 18,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  contactInfo: {
    flex: 1,
  },
  contactLabel: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  contactValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  contactButton: {
    backgroundColor: colors.successSurface,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  contactButtonText: {
    color: colors.successText,
    fontSize: 13,
    fontWeight: '900',
  },
  categoryRail: {
    gap: 10,
    paddingRight: 8,
  },
  categoryTab: {
    minWidth: 104,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryTabActive: {
    backgroundColor: colors.foodSurface,
    borderColor: colors.food,
  },
  categoryTabText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4,
  },
  categoryTabTextActive: {
    color: colors.foodTextSoft,
  },
  categoryTabMeta: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  categoryTabMetaActive: {
    color: colors.foodText,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 12,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
  },
  sectionMeta: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
  },
  menuRow: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuImage: {
    width: 82,
    height: 82,
    borderRadius: 20,
    overflow: 'hidden',
  },
  menuImageInner: {
    borderRadius: 20,
  },
  menuBody: {
    flex: 1,
    justifyContent: 'space-between',
  },
  menuName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
  },
  menuDescription: {
    color: colors.textSecondary,
    fontSize: 13,
    marginBottom: 8,
  },
  menuBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  menuPrice: {
    color: colors.food,
    fontSize: 15,
    fontWeight: '900',
  },
  addButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
  },
  quantityActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  quantityButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.foodSurface,
    borderWidth: 1,
    borderColor: colors.food,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityButtonGhost: {
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
  },
  quantityButtonText: {
    color: colors.foodTextSoft,
    fontSize: 15,
    fontWeight: '900',
  },
  quantityButtonGhostText: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    lineHeight: 20,
  },
  emptyBlock: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    padding: 18,
    marginBottom: 14,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
});
