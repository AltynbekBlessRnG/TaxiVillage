import React, { useCallback, useMemo, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { ServiceScreen } from '../../components/ServiceScreen';
import { TouchableOpacity } from '../../components/Touchable';
import { OptionPickerModal } from '../../components/OptionPickerModal';
import { AddressField, knownPassengerAddress, type AddressValue } from '../../components/Sheet/AddressField';
import { showAlert } from '../../components/AppAlert';
import {
  buildIntercityDateOptions,
  composeIntercityDepartureAt,
  INTERCITY_TIME_OPTIONS,
} from '../../constants/intercity';
import {
  apiErrorText,
  CARGO_STATUS_LABELS,
  CARGO_VEHICLE_LABELS,
  cargoApi,
  type CargoOrder,
  type CargoVehicle,
} from '../../api/cargo';
import { colors, themedList } from '../../theme/colors';
import { cargoStyles as s } from './cargoStyles';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'CargoHome'>;

// What people here move most; a tap adds the word, the rest is typed.
const QUICK_WHAT = themedList(() => ([t("Переезд"), t("Мебель"), t("Стройматериалы"), t("Уголь, дрова"), t("Сено"), t("Скот")]));
const VEHICLES: CargoVehicle[] = ['ANY', 'PICKUP', 'GAZELLE', 'TRUCK'];
const LOADERS = [0, 1, 2, 3];

export const CargoHomeScreen: React.FC<Props> = ({ navigation }) => {
  const dateOptions = useMemo(() => buildIntercityDateOptions(7), []);
  const [from, setFrom] = useState<AddressValue>(knownPassengerAddress);
  const [to, setTo] = useState<AddressValue>({ address: '', coords: null });
  const [what, setWhat] = useState('');
  const [vehicle, setVehicle] = useState<CargoVehicle>('ANY');
  const [loaders, setLoaders] = useState(0);
  const [later, setLater] = useState(false);
  const [date, setDate] = useState(dateOptions[0]?.value);
  const [time, setTime] = useState('10:00');
  const [price, setPrice] = useState('');
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);
  const [sending, setSending] = useState(false);
  const [active, setActive] = useState<CargoOrder | null>(null);

  useFocusEffect(
    useCallback(() => {
      cargoApi
        .mine()
        .then((mine) => setActive(mine.active))
        .catch(() => null);
      return undefined;
    }, []),
  );

  const addWhat = (word: string) =>
    setWhat((current) => (current.trim() ? `${current.trim().replace(/[,.]$/, '')}, ${word.toLowerCase()}` : word));

  const submit = async () => {
    if (sending) return;
    if (!from.address.trim() || !to.address.trim()) {
      showAlert(t("Грузовое"), t("Напишите, откуда забрать и куда отвезти: улицу и дом или ориентир."));
      return;
    }
    if (what.trim().length < 2) {
      showAlert(t("Грузовое"), t("Напишите, что нужно перевезти."));
      return;
    }
    if (!(Number(price) >= 100)) {
      showAlert(t("Грузовое"), t("Напишите, сколько готовы заплатить. Водители предложат свои цены, вы выберете."));
      return;
    }
    setSending(true);
    try {
      const order = await cargoApi.create({
        pickupAddress: from.address.trim(),
        pickupLat: from.coords?.lat,
        pickupLng: from.coords?.lng,
        dropoffAddress: to.address.trim(),
        dropoffLat: to.coords?.lat,
        dropoffLng: to.coords?.lng,
        description: what.trim(),
        vehicle,
        loaders,
        scheduledAt: later && date ? composeIntercityDepartureAt(date, time) : undefined,
        price: Number(price),
      });
      navigation.navigate('CargoOrderStatus', { orderId: order.id });
    } catch (error: any) {
      const existing = error?.response?.data?.orderId;
      if (existing) {
        navigation.navigate('CargoOrderStatus', { orderId: existing });
        return;
      }
      showAlert(t("Не получилось"), apiErrorText(error, t("Не удалось создать заказ")));
    } finally {
      setSending(false);
    }
  };

  if (active) {
    return (
      <ServiceScreen accentColor={colors.accent} title={t("Грузовое")} onBack={() => navigation.goBack()}>
        <TouchableOpacity
          style={[s.card, s.row]}
          onPress={() => navigation.navigate('CargoOrderStatus', { orderId: active.id })}
          accessibilityRole="button"
        >
          <Ionicons name="cube-outline" size={24} color={colors.accentText} />
          <View style={s.flex}>
            <Text style={s.personName}>{CARGO_STATUS_LABELS[active.status]}</Text>
            <Text style={s.personSub} numberOfLines={1}>
              {active.pickupAddress} → {active.dropoffAddress}
            </Text>
            {active.status === 'OPEN' && (active._count?.offers ?? 0) > 0 ? (
              <Text style={[s.personSub, { color: colors.accentText }]}>{t("Предложений: {0}", [active._count?.offers])}</Text>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.sheetTextSecondary} />
        </TouchableOpacity>
        <Text style={s.hint}>{t("Новый грузовой заказ можно сделать, когда этот завершится или вы его отмените.")}</Text>
      </ServiceScreen>
    );
  }

  return (
    <ServiceScreen
      accentColor={colors.accent}
      title={t("Грузовое")}
      onBack={() => navigation.goBack()}
      footer={
        <TouchableOpacity
          style={[s.primary, sending && s.disabled]}
          onPress={() => submit().catch(() => null)}
          disabled={sending}
          accessibilityRole="button"
        >
          <Text style={s.primaryText}>{sending ? t("Отправляем…") : t("Найти водителя")}</Text>
        </TouchableOpacity>
      }
    >
      <Text style={[s.hint, { marginBottom: 14 }]}>
        {t("Назовите свою цену. Водители грузовых машин предложат свои, а вы выберете, с кем ехать.")}</Text>

      <AddressField label={t("Откуда забрать")} value={from} onChange={setFrom} />
      <AddressField label={t("Куда отвезти")} value={to} onChange={setTo} color={colors.danger} />

      <Text style={s.sectionLabel}>{t("Что везём")}</Text>
      <TextInput
        style={[s.input, s.multiline]}
        value={what}
        onChangeText={setWhat}
        placeholder={t("Например: диван, холодильник и 10 коробок")}
        placeholderTextColor={colors.textTertiary}
        multiline
        maxLength={500}
        accessibilityLabel={t("Что нужно перевезти")}
      />
      <View style={s.choiceRow}>
        {QUICK_WHAT.map((word) => (
          <TouchableOpacity
            key={word}
            style={[s.choiceChip, { minHeight: 40, flexGrow: 0 }]}
            onPress={() => addWhat(word)}
            accessibilityRole="button"
            accessibilityLabel={t("Добавить: {0}", [word])}
          >
            <Text style={s.choiceText}>{word}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={s.sectionLabel}>{t("Какая машина нужна")}</Text>
      <View style={s.choiceRow}>
        {VEHICLES.map((option) => {
          const selected = vehicle === option;
          return (
            <TouchableOpacity
              key={option}
              style={[s.choiceChip, { flexBasis: '45%' }, selected && s.choiceChipActive]}
              onPress={() => setVehicle(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[s.choiceText, selected && s.choiceTextActive]}>
                {option === 'ANY' ? t("Любая подойдёт") : CARGO_VEHICLE_LABELS[option]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={s.sectionLabel}>{t("Грузчики")}</Text>
      <View style={s.choiceRow}>
        {LOADERS.map((count) => {
          const selected = loaders === count;
          return (
            <TouchableOpacity
              key={count}
              style={[s.choiceChip, selected && s.choiceChipActive]}
              onPress={() => setLoaders(count)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={count === 0 ? t("Без грузчиков") : t("Грузчиков: {0}", [count])}
            >
              <Text style={[s.choiceText, selected && s.choiceTextActive]}>
                {count === 0 ? t("Не нужны") : count === 3 ? '3+' : count}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={s.sectionLabel}>{t("Когда")}</Text>
      <View style={s.choiceRow}>
        {[false, true].map((option) => {
          const selected = later === option;
          return (
            <TouchableOpacity
              key={String(option)}
              style={[s.choiceChip, selected && s.choiceChipActive]}
              onPress={() => setLater(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[s.choiceText, selected && s.choiceTextActive]}>
                {option ? t("Ко времени") : t("Сейчас")}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {later ? (
        <View style={[s.row, { marginTop: -8, marginBottom: 20 }]}>
          <TouchableOpacity style={[s.ghost, s.flex]} onPress={() => setPicker('date')} accessibilityRole="button">
            <Text style={s.ghostText}>{dateOptions.find((option) => option.value === date)?.label}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.ghost, s.flex]} onPress={() => setPicker('time')} accessibilityRole="button">
            <Text style={s.ghostText}>{time}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <Text style={s.sectionLabel}>{t("Ваша цена")}</Text>
      <View style={s.priceField}>
        <TextInput
          style={s.priceInput}
          value={price}
          onChangeText={(text) => setPrice(text.replace(/\D/g, '').slice(0, 7))}
          keyboardType="number-pad"
          placeholder={t("Например, 5000")}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={t("Ваша цена в тенге")}
        />
        <Text style={s.priceUnit}>₸</Text>
      </View>

      <OptionPickerModal
        visible={picker === 'date'}
        title={t("Какой день")}
        options={dateOptions}
        selectedValue={date}
        onSelect={setDate}
        onClose={() => setPicker(null)}
      />
      <OptionPickerModal
        visible={picker === 'time'}
        title={t("Во сколько")}
        options={INTERCITY_TIME_OPTIONS.map((option) => ({ value: option, label: option }))}
        selectedValue={time}
        onSelect={setTime}
        onClose={() => setPicker(null)}
      />
    </ServiceScreen>
  );
};
