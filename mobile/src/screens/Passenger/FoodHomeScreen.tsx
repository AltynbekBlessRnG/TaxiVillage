import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text } from '../../theme/Typography';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { ServiceScreen } from '../../components/ServiceScreen';
import { resolveApiAssetUrl } from '../../utils/assets';
import { FoodCoverArt } from '../../components/Food/FoodCoverArt';
import { colors, themed, themedList } from '../../theme/colors';
import { FadeInScreen } from '../../components/FadeInScreen';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'FoodHome'>;

type CatalogCategoryId =
  | 'all'
  | 'burgers'
  | 'pizza'
  | 'sushi'
  | 'doner'
  | 'grill'
  | 'coffee'
  | 'bakery';

type QuickFilterId = 'fast' | 'budget';

type RestaurantSummary = {
  id: string;
  name: string;
  whatsAppPhone?: string | null;
  cuisine?: string | null;
  description?: string | null;
  etaMinutes?: number | null;
  minOrder?: number | null;
  rating?: number | null;
  coverImageUrl?: string | null;
  tone?: string | null;
};

const FOOD_CATEGORIES: Array<{
  id: CatalogCategoryId;
  label: string;
  emoji: string;
  keywords: string[];
}> = themedList(() => ([
  { id: 'all', label: t("Все"), emoji: '🍽️', keywords: [] },
  { id: 'burgers', label: t("Бургеры"), emoji: '🍔', keywords: ['бургер', 'burger'] },
  { id: 'pizza', label: t("Пицца"), emoji: '🍕', keywords: ['пицц', 'pizza'] },
  { id: 'sushi', label: t("Суши"), emoji: '🍣', keywords: ['суш', 'ролл', 'sushi'] },
  { id: 'doner', label: t("Донер"), emoji: '🌯', keywords: ['донер', 'шаур', 'шаверм', 'doner'] },
  { id: 'grill', label: t("Шашлык"), emoji: '🍢', keywords: ['шашл', 'грил', 'grill', 'bbq'] },
  { id: 'coffee', label: t("Кофе"), emoji: '☕', keywords: ['кофе', 'coffee', 'cafe', 'кафе'] },
  { id: 'bakery', label: t("Выпечка"), emoji: '🥐', keywords: ['выпеч', 'булоч', 'пекар', 'dessert'] },
]));

// Places can't be rated yet (the stored 5.0 is a column default), so no
// stars, no «Высокий рейтинг» and no rating filter until reviews exist.
const QUICK_FILTERS: Array<{ id: QuickFilterId; label: string }> = themedList(() => ([
  { id: 'fast', label: t("До 30 мин") },
  { id: 'budget', label: t("от 1500 ₸") },
]));

function getCategoryMatches(restaurant: RestaurantSummary) {
  const haystack = [restaurant.name, restaurant.cuisine, restaurant.description]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return FOOD_CATEGORIES.filter((category) => {
    if (category.id === 'all') {
      return false;
    }

    return category.keywords.some((keyword) => haystack.includes(keyword));
  }).map((category) => category.id);
}

function getPromoTag(restaurant: RestaurantSummary) {
  const text = [restaurant.cuisine, restaurant.description].filter(Boolean).join(' ').toLowerCase();

  if (/(бесплатн|free delivery|доставка 0)/i.test(text)) {
    return t("Бесплатная доставка");
  }

  if (Number(restaurant.etaMinutes ?? 40) <= 25) {
    return t("Быстро привезут");
  }

  return null;
}

export const FoodHomeScreen: React.FC<Props> = ({ navigation }) => {
  const [loading, setLoading] = useState(true);
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [activeCategory, setActiveCategory] = useState<CatalogCategoryId>('all');
  const [activeFilter, setActiveFilter] = useState<QuickFilterId | null>(null);

  const loadRestaurants = useCallback(() => {
    setLoading(true);
    apiClient
      .get('/merchants/public')
      .then((response) => setRestaurants(response.data))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadRestaurants();
  }, [loadRestaurants]);

  useFocusEffect(
    useCallback(() => {
      loadRestaurants();
    }, [loadRestaurants]),
  );

  const enrichedRestaurants = useMemo(
    () =>
      restaurants.map((restaurant) => ({
        ...restaurant,
        categories: getCategoryMatches(restaurant),
      })),
    [restaurants],
  );

  // With a single place the "pick of the day" would just repeat the card below.
  const featuredRestaurant = enrichedRestaurants.length > 1 ? enrichedRestaurants[0] : null;

  // Only kinds of food someone in town actually cooks: a «Суши» chip with no
  // sushi place behind it is a dead end, not a choice.
  const availableCategories = useMemo(
    () => FOOD_CATEGORIES.filter((category) => category.id === 'all'
      || enrichedRestaurants.some((restaurant) => restaurant.categories.includes(category.id))),
    [enrichedRestaurants],
  );
  // Filters only sort between places; with one or none there is nothing to sort.
  const showFilters = enrichedRestaurants.length > 1;

  const filteredRestaurants = useMemo(() => {
    return enrichedRestaurants.filter((restaurant) => {
      if (activeCategory !== 'all' && !restaurant.categories.includes(activeCategory)) {
        return false;
      }

      if (activeFilter === 'fast' && Number(restaurant.etaMinutes ?? 40) > 30) {
        return false;
      }

      if (activeFilter === 'budget' && Number(restaurant.minOrder ?? 99999) > 1500) {
        return false;
      }

      return true;
    });
  }, [activeCategory, activeFilter, enrichedRestaurants]);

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
      eyebrow={t("Еда")}
      title={t("Рестораны")}
      subtitle=""
      backLabel={t("К карте")}
      onBack={() => navigation.goBack()}
    >
      <TouchableOpacity
        style={styles.historyButton}
        onPress={() => navigation.navigate('FoodOrderHistory')}
      >
        <Ionicons name="receipt-outline" size={20} color={colors.foodText} />
        <Text style={styles.historyButtonText}>{t("Мои заказы")}</Text>
        <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
      </TouchableOpacity>
      {featuredRestaurant ? (
        <TouchableOpacity
          style={styles.featuredCard}
          activeOpacity={0.92}
          onPress={() =>
            navigation.navigate('Restaurant', {
              restaurantId: featuredRestaurant.id,
              restaurantName: featuredRestaurant.name,
            })
          }
        >
          <FoodCoverArt
            imageUrl={resolveApiAssetUrl(featuredRestaurant.coverImageUrl)}
            seed={featuredRestaurant.id}
            hints={[featuredRestaurant.cuisine, featuredRestaurant.description, featuredRestaurant.name]}
            style={styles.featuredImage}
            imageStyle={styles.featuredImageInner}
          >
            <View style={styles.featuredOverlay} />
            <View style={styles.featuredContent}>
              <Text style={styles.featuredEyebrow}>{t("Подборка дня")}</Text>
              <Text style={styles.featuredTitle}>{featuredRestaurant.name}</Text>
              <Text style={styles.featuredSubtitle} numberOfLines={2}>
                {featuredRestaurant.description || featuredRestaurant.cuisine || t("Вкусный вечер рядом")}
              </Text>
              <View style={styles.featuredMetaRow}>
                <Text style={styles.featuredChip}>{featuredRestaurant.etaMinutes || 35} {" "}{t("мин")}</Text>
              </View>
            </View>
          </FoodCoverArt>
        </TouchableOpacity>
      ) : null}

      {availableCategories.length > 1 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryRail}
      >
        {availableCategories.map((category) => {
          const active = activeCategory === category.id;
          return (
            <TouchableOpacity
              key={category.id}
              style={styles.categoryCard}
              onPress={() => setActiveCategory(category.id)}
            >
              <View style={[styles.categoryIconWrap, active && styles.categoryIconWrapActive]}>
                <Text style={styles.categoryEmoji}>{category.emoji}</Text>
              </View>
              <Text style={[styles.categoryLabel, active && styles.categoryLabelActive]}>
                {category.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      ) : null}

      {showFilters ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRail}
      >
        {QUICK_FILTERS.map((filter) => {
          const active = activeFilter === filter.id;
          return (
            <TouchableOpacity
              key={filter.id}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setActiveFilter((current) => (current === filter.id ? null : filter.id))}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {filter.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      ) : null}

      {filteredRestaurants.length === 0 ? (
        <View style={styles.emptyBlock}>
          <Text style={styles.emptyTitle}>
            {restaurants.length === 0 ? t("Заведения скоро появятся") : t("Ничего не нашлось")}
          </Text>
          <Text style={styles.emptyText}>
            {restaurants.length === 0
              ? t("Кафе Ушарала подключаются к Zhetysu Go. Пока можно заказать такси или курьера.")
              : t("Уберите фильтр или выберите «Все», чтобы увидеть остальные заведения.")}
          </Text>
        </View>
      ) : null}

      {filteredRestaurants.map((restaurant) => (
        <TouchableOpacity
          key={restaurant.id}
          style={styles.restaurantCard}
          activeOpacity={0.92}
          onPress={() =>
            navigation.navigate('Restaurant', {
              restaurantId: restaurant.id,
              restaurantName: restaurant.name,
            })
          }
        >
          <FoodCoverArt
            imageUrl={resolveApiAssetUrl(restaurant.coverImageUrl)}
            seed={restaurant.id}
            hints={[restaurant.cuisine, restaurant.description, restaurant.name]}
            style={styles.restaurantImage}
            imageStyle={styles.restaurantImageInner}
          >
            <View style={styles.restaurantImageOverlay} />
            <View style={styles.etaBadge}>
              <Ionicons name="time-outline" size={14} color={colors.white} />
              <Text style={styles.etaText}>{restaurant.etaMinutes || 35} {" "}{t("мин")}</Text>
            </View>
          </FoodCoverArt>

          <View style={styles.restaurantBody}>
            <View style={styles.flex}>
              <Text style={styles.restaurantName} numberOfLines={1}>{restaurant.name}</Text>
              <Text style={styles.restaurantSecondary} numberOfLines={1}>
                {[
                  restaurant.cuisine || restaurant.description || 'Кухня уточняется',
                  Number(restaurant.minOrder) > 0 ? `от ${Math.round(Number(restaurant.minOrder))} ₸` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {getPromoTag(restaurant) ? (
                <Text style={styles.restaurantPromoText}>{getPromoTag(restaurant)}</Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
          </View>
        </TouchableOpacity>
      ))}
    </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  historyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    borderRadius: 18,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  historyButtonText: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.sheet,
  },
  featuredCard: {
    marginBottom: 18,
  },
  featuredImage: {
    minHeight: 180,
    borderRadius: 28,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  featuredImageInner: {
    borderRadius: 28,
  },
  featuredOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(9,9,11,0.32)',
  },
  featuredContent: {
    padding: 22,
  },
  featuredEyebrow: {
    color: colors.foodTextSoft,
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 8,
  },
  featuredTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900',
    marginBottom: 8,
  },
  featuredSubtitle: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  featuredMetaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  featuredChip: {
    color: colors.foodTextSoft,
    fontSize: 12,
    fontWeight: '800',
  },
  categoryRail: {
    gap: 12,
    paddingBottom: 6,
    marginBottom: 14,
  },
  categoryCard: {
    width: 82,
    alignItems: 'center',
  },
  categoryIconWrap: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryIconWrapActive: {
    backgroundColor: colors.foodSurface,
    borderColor: colors.food,
  },
  categoryEmoji: {
    fontSize: 28,
  },
  categoryLabel: {
    color: colors.sheetTextSecondary,
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  categoryLabelActive: {
    color: colors.text,
  },
  filterRail: {
    gap: 10,
    paddingBottom: 6,
    marginBottom: 14,
  },
  filterChip: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  filterChipActive: {
    backgroundColor: colors.foodSurface,
    borderColor: colors.food,
  },
  filterChipText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: colors.foodTextSoft,
  },
  flex: { flex: 1, minWidth: 0 },
  // One card: picture on top, name and chevron under it, like the mockup.
  restaurantCard: {
    marginBottom: 14,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    backgroundColor: colors.sheetCard,
    overflow: 'hidden',
  },
  restaurantImage: {
    height: 150,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  restaurantImageInner: {},
  restaurantImageOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(9,9,11,0.12)',
  },
  etaBadge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(16,17,20,0.82)',
  },
  // The badge stays dark in both themes, so its text stays white.
  etaText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '800',
  },
  restaurantBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  restaurantName: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 3,
  },
  restaurantSecondary: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
  },
  restaurantPromoText: {
    color: colors.successText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 4,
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
