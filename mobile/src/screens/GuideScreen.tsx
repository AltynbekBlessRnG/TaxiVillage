import React, { useCallback, useRef, useState } from 'react';
import { Text } from '../theme/Typography';
import {
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { TouchableOpacity } from '../components/Touchable';
import { colors, themed } from '../theme/colors';
import { t } from '../i18n';
import type { RootStackParamList } from '../navigation/AppNavigator';

export type GuideRole = 'PASSENGER' | 'DRIVER' | 'MERCHANT';

type Step = { icon: keyof typeof Ionicons.glyphMap; title: string; body: string };

/** Built on each render so the steps follow the chosen language. */
function stepsFor(role: GuideRole): Step[] {
  if (role === 'DRIVER') {
    return [
      {
        icon: 'person-circle-outline',
        title: t("Заполните профиль"),
        body: t("В меню → «Мой профиль» укажите имя, машину и госномер. Пассажир видит их, когда вы едете к нему."),
      },
      {
        icon: 'radio-button-on-outline',
        title: t("Выйдите на линию"),
        body: t("Нажмите «Выйти на линию» — заказы начнут приходить. Разрешите приложению работать в фоне, чтобы не пропустить заказ."),
      },
      {
        icon: 'flash-outline',
        title: t("Новый заказ"),
        body: t("Вы видите, откуда и куда ехать и цену. Нажмите «Принять» — заказ ваш. Не подходит — пропустите."),
      },
      {
        icon: 'flag-outline',
        title: t("Поездка по шагам"),
        body: t("Приехали за клиентом: «На месте». Сел в машину: «В путь». Довезли: «Завершить». За поездку пассажир платит вам."),
      },
      {
        icon: 'wallet-outline',
        title: t("Бонусы и баланс"),
        body: t("Бонусы по акциям копятся в меню → «Баланс». Оттуда же их можно вывести."),
      },
      {
        icon: 'cube-outline',
        title: t("Грузы и межгород"),
        body: t("Есть грузовая машина или едете в другой город? Включите это в профиле — откроются грузовые заказы и межгород."),
      },
    ];
  }
  if (role === 'MERCHANT') {
    return [
      {
        icon: 'storefront-outline',
        title: t("Ваше заведение"),
        body: t("В настройках укажите название, адрес, телефон и стоимость доставки."),
      },
      {
        icon: 'restaurant-outline',
        title: t("Меню"),
        body: t("Добавьте блюда с ценами и фото. Если блюда нет в наличии, отключите его — удалять не нужно."),
      },
      {
        icon: 'power-outline',
        title: t("Открыто или закрыто"),
        body: t("Когда заведение открыто, клиенты видят его и могут заказать. Закончили работу — закройте."),
      },
      {
        icon: 'receipt-outline',
        title: t("Заказы"),
        body: t("О новом заказе придёт уведомление. Примите его и выставьте удалёнку в Kaspi. Деньги пришли: готовьте и выберите, кто повезёт, ваш курьер или наш."),
      },
    ];
  }
  return [
    {
      icon: 'location-outline',
      title: t("Куда едем?"),
      body: t("Нажмите «Куда едем?» и найдите адрес или ориентир: базар, акимат, школу. Можно поставить точку на карте и добавить остановку."),
    },
    {
      icon: 'pricetag-outline',
      title: t("Цену предлагаете вы"),
      body: t("Приложение подскажет обычную цену, можно предложить свою. Водители увидят заказ, и первый, кто примет, приедет."),
    },
    {
      icon: 'car-outline',
      title: t("Водитель едет"),
      body: t("Вы увидите машину, госномер и где она сейчас. Можно написать в чат или позвонить. Платите водителю после поездки."),
    },
    {
      icon: 'apps-outline',
      title: t("Не только такси"),
      body: t("Внизу главного экрана: курьер, еда из кафе, межгород и грузовое."),
    },
    {
      icon: 'menu-outline',
      title: t("Всё остальное — в меню"),
      body: t("История заказов, мои адреса, уведомления. Этот гайд тоже там: «Как пользоваться»."),
    },
  ];
}

const seenKey = (role: GuideRole) => `guide-seen:${role}`;

/**
 * Opens the guide the first time someone reaches their home screen in a role.
 * Storage failures just mean the guide is not shown — never a blocked screen.
 */
export async function showGuideOnce(
  navigate: (screen: 'Guide', params: { role: GuideRole }) => void,
  role: GuideRole,
) {
  try {
    if (await AsyncStorage.getItem(seenKey(role))) return;
    await AsyncStorage.setItem(seenKey(role), '1');
  } catch {
    return;
  }
  navigate('Guide', { role });
}

type Props = NativeStackScreenProps<RootStackParamList, 'Guide'>;

export const GuideScreen: React.FC<Props> = ({ navigation, route }) => {
  const { width } = useWindowDimensions();
  const steps = stepsFor(route.params?.role ?? 'PASSENGER');
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList<Step>>(null);
  const last = index === steps.length - 1;

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

  const next = () => {
    if (last) {
      close();
      return;
    }
    listRef.current?.scrollToIndex({ index: index + 1, animated: true });
    setIndex(index + 1);
  };

  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(event.nativeEvent.contentOffset.x / width));
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Text style={styles.counter}>{t("{0} из {1}", [String(index + 1), String(steps.length)])}</Text>
        {!last ? (
          <TouchableOpacity onPress={close} accessibilityRole="button" hitSlop={12}>
            <Text style={styles.skip}>{t("Пропустить")}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <FlatList
        ref={listRef}
        data={steps}
        keyExtractor={(step) => step.title}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item }) => (
          <View style={[styles.page, { width }]}>
            <View style={styles.iconWrap}>
              <Ionicons name={item.icon} size={52} color={colors.accent} />
            </View>
            <Text style={styles.title} accessibilityRole="header">
              {item.title}
            </Text>
            <Text style={styles.body}>{item.body}</Text>
          </View>
        )}
      />

      <View style={styles.footer}>
        <View style={styles.dots} accessible={false}>
          {steps.map((step, i) => (
            <View key={step.title} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
        <TouchableOpacity style={styles.button} onPress={next} accessibilityRole="button">
          <Text style={styles.buttonText}>{last ? t("Начать") : t("Далее")}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = themed(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingTop: 8,
      minHeight: 44,
    },
    counter: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
    skip: { color: colors.accentText, fontSize: 15, fontWeight: '700' },
    page: { flex: 1, paddingHorizontal: 28, justifyContent: 'center' },
    iconWrap: {
      width: 96,
      height: 96,
      borderRadius: 28,
      backgroundColor: colors.accentSurface,
      borderWidth: 1,
      borderColor: colors.accentBorder,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 28,
    },
    title: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '800', marginBottom: 14 },
    body: { color: colors.textMuted, fontSize: 17, lineHeight: 25 },
    footer: { paddingHorizontal: 20, paddingBottom: 12, gap: 18 },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.borderStrong },
    dotActive: { width: 22, backgroundColor: colors.accent },
    button: {
      minHeight: 54,
      borderRadius: 16,
      backgroundColor: colors.surfaceInverse,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonText: { color: colors.textInverse, fontSize: 17, fontWeight: '800' },
  }),
);
