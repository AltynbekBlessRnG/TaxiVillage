import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../../theme/Typography';
import {
  Linking,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { ServiceScreen } from '../../components/ServiceScreen';
import { openWhatsAppOrder } from '../../utils/foodWhatsapp';
import { resolveApiAssetUrl } from '../../utils/assets';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { colors, themed } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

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
  const scrollRef = useRef<ScrollViewInstance>(null);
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
          title: t("Ошибка"),
          message: t("Не удалось загрузить меню"),
          primaryLabel: t("Понятно"),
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

  const handleScroll = (offsetY: number) => {
    if (isProgrammaticScrollRef.current || categories.length === 0) {
      return;
    }

    const y = offsetY + 220;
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

  // Same tree as the loaded screen, so the sheet stays put when data lands.
  if (loading) {
    return (
      <FadeInScreen>
        <ServiceScreen asSheet loading accentColor={colors.food} title={restaurantName} />
      </FadeInScreen>
    );
  }

  return (
    <FadeInScreen>
    <ServiceScreen
      asSheet
      accentColor={colors.food}
      eyebrow={t("Меню")}
      title={restaurantName}
      subtitle=""
      backLabel={t("К заведениям")}
      onBack={() => navigation.goBack()}
      // One scroll for the whole menu: a scroll view of its own inside the
      // sheet's hid its position from the sheet, so a pull up the list could
      // close the sheet instead of scrolling back.
      scrollRef={scrollRef}
      onScrollY={handleScroll}
      // Always in reach: the cart used to sit after the last dish, so after
      // adding a plov the way to order was a scroll to the bottom.
      footer={
        <TouchableOpacity
          style={[styles.cartButton, totalItems === 0 && styles.cartButtonEmpty]}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={
            totalItems > 0 ? t("Корзина: {0}, {1} тенге", [totalItems, Math.round(totalPrice)]) : t("Корзина пуста")
          }
          onPress={() =>
            totalItems > 0
              ? navigation.navigate('Cart', {
                  restaurantId,
                  restaurantName,
                  merchantWhatsAppPhone: merchant?.whatsAppPhone || null,
                  items: cart,
                })
              : openModal({
                  title: t("Корзина пуста"),
                  message: t("Сначала добавьте хотя бы одно блюдо."),
                  primaryLabel: t("Понятно"),
                })
          }
        >
          {totalItems > 0 ? (
            <>
              <Text style={styles.cartText}>{t("Корзина · {0}", [totalItems])}</Text>
              <Text style={styles.cartText}>{Math.round(totalPrice)} ₸</Text>
            </>
          ) : (
            <Text style={[styles.cartText, styles.cartTextEmpty]}>{t("Корзина пуста")}</Text>
          )}
        </TouchableOpacity>
      }
    >
        <FoodCoverArt
          imageUrl={resolveApiAssetUrl(merchant?.coverImageUrl)}
          seed={merchant?.id || restaurantId}
          hints={[merchant?.cuisine, merchant?.description, merchant?.name || restaurantName]}
          emojiSize={132}
          style={styles.hero}
          imageStyle={styles.heroImage}
        >
          <View style={styles.heroShade} />
          <View style={styles.heroMeta}>
            <View style={styles.heroMetaItem}>
              <Ionicons name="time-outline" size={15} color={colors.white} />
              <Text style={styles.heroMetaText}>{merchant?.etaMinutes || 35} {" "}{t("мин")}</Text>
            </View>
            {Number(merchant?.minOrder) > 0 ? (
              <Text style={styles.heroMetaText}>{t("от {0} ₸", [Math.round(Number(merchant.minOrder))])}</Text>
            ) : null}
            {merchant?.cuisine ? <Text style={styles.heroMetaText} numberOfLines={1}>{merchant.cuisine}</Text> : null}
          </View>
        </FoodCoverArt>

        {/* A backup line to the café only means something when there is a number. */}
        {merchant?.whatsAppPhone ? (
        <View style={styles.contactRow}>
          <View style={styles.contactInfo}>
            <Text style={styles.contactLabel}>{t("Резервная связь с заведением")}</Text>
            <Text style={styles.contactValue}>{merchant.whatsAppPhone}</Text>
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
                    title: t("WhatsApp недоступен"),
                    message: t("Напишите ресторану вручную: {0}", [merchant.whatsAppPhone]),
                    primaryLabel: t("Позвонить"),
                    secondaryLabel: t("Позже"),
                    onPrimary: () => {
                      closeModal();
                      Linking.openURL(`tel:${merchant.whatsAppPhone}`).catch(() => null);
                    },
                    onSecondary: closeModal,
                  });
                }
              }}
            >
              <Text style={styles.contactButtonText}>{t("Написать в WhatsApp")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        ) : null}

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
            <Text style={styles.emptyTitle}>{t("Меню пока пустое")}</Text>
            <Text style={styles.emptyText}>
              {t("У этого заведения еще нет опубликованных категорий и блюд.")}</Text>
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
                      {item.description || t("Без описания")}
                    </Text>
                    <View style={styles.menuBottomRow}>
                    <Text style={styles.menuPrice}>{Math.round(Number(item.price))} ₸</Text>
                      <View style={styles.quantityActions}>
                        {qty > 0 ? (
                          <TouchableOpacity
                            hitSlop={3}
                            style={[styles.quantityButton, styles.quantityButtonGhost]}
                            onPress={() => removeFromCart(item.id)}
                            accessibilityRole="button"
                            accessibilityLabel={t("Убрать одну порцию: {0}", [item.name])}
                          >
                            <Ionicons name="remove" size={20} color={colors.text} />
                          </TouchableOpacity>
                        ) : null}
                        {/* The count sits between − and +, as on any stepper;
                            «+ 1» on the button read as "add one more". */}
                        {qty > 0 ? <Text style={styles.quantityCount}>{qty}</Text> : null}
                        <TouchableOpacity
                          hitSlop={3}
                          style={styles.quantityButton}
                          onPress={() => addToCart(item)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            qty > 0
                              ? t("Добавить ещё: {0}, в корзине {1}", [item.name, qty])
                              : t("Добавить в корзину: {0}", [item.name])
                          }
                        >
                          <Ionicons name="add" size={20} color={colors.onFood} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ))}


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

const styles = themed(() => StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.sheet,
  },
  hero: {
    height: 150,
    borderRadius: 24,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    marginBottom: 14,
  },
  heroImage: {
    borderRadius: 24,
  },
  // A dark band under the facts, so they read on any picture.
  heroShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 64,
    backgroundColor: 'rgba(16,17,20,0.72)',
  },
  heroMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  heroMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  // Sits on the dark heroShade band in both themes, so it stays white.
  heroMetaText: {
    flexShrink: 1,
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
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
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  contactInfo: {
    flex: 1,
  },
  contactLabel: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  categoryTabActive: {
    backgroundColor: colors.food,
    borderColor: colors.food,
  },
  categoryTabText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '700',
  },
  categoryTabTextActive: {
    color: colors.onFood,
    fontWeight: '800',
  },
  categoryTabMeta: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  categoryTabMetaActive: {
    color: colors.onFood,
    opacity: 0.7,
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
  menuRow: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.sheetBorder,
  },
  menuImage: {
    width: 76,
    height: 76,
    borderRadius: 16,
    overflow: 'hidden',
  },
  menuImageInner: {
    borderRadius: 16,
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
    color: colors.sheetTextSecondary,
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
    color: colors.foodText,
    fontSize: 17,
    fontWeight: '900',
  },
  addButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.sheetCard,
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
  quantityCount: {
    minWidth: 24,
    textAlign: 'center',
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  // Square steppers: − on grey, + filled orange, as in the approved mockup.
  quantityButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.food,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityButtonGhost: {
    backgroundColor: colors.sheetRaised,
  },
  cartButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.surfaceInverse,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  cartButtonEmpty: {
    justifyContent: 'center',
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  cartText: {
    color: colors.textInverse,
    fontSize: 16,
    fontWeight: '900',
  },
  cartTextEmpty: {
    color: colors.sheetTextSecondary,
    fontWeight: '700',
  },
  emptyBlock: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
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
    color: colors.sheetTextSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
}));
