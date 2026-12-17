import React, { useCallback, useEffect, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { TouchableOpacity } from '../../components/Touchable';
import { ServiceScreen } from '../../components/ServiceScreen';
import { FadeInScreen } from '../../components/FadeInScreen';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { colors, themed } from '../../theme/colors';
import { formatPhoneInput, isCompletePhone, toE164 } from '../../utils/phone';
import type { RidePromoStatus } from './home/useRideQuote';
import { t, dateLocale } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'PassengerCashback'>;

/** The passenger's cashback: what is on the balance and how it reaches Kaspi. */
export type PassengerCashback = {
  promo: RidePromoStatus;
  balance: number;
  underReview: number;
  paidTotal: number;
  rides: Array<{
    id: string;
    finishedAt: string | null;
    toAddress: string;
    promoState: 'CASHBACK_DONE' | 'CASHBACK_REVIEW' | 'CASHBACK_REJECTED';
    promoCashback: number;
    cashbackPayoutId: string | null;
  }>;
  withdrawal: {
    min: number;
    canWithdraw: boolean;
    pending: { id: string; amount: number; createdAt: string } | null;
    kaspiPhone: string;
  };
};

const RIDE_STATUS: Record<PassengerCashback['rides'][number]['promoState'], string> = themed(() => ({
  CASHBACK_DONE: t("на балансе"),
  CASHBACK_REVIEW: t("на проверке"),
  CASHBACK_REJECTED: t("отказано"),
}));

export const PassengerCashbackScreen: React.FC<Props> = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PassengerCashback | null>(null);
  const [kaspiPhone, setKaspiPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [modal, setModal] = useState({ visible: false, title: '', message: '' });

  const showError = (error: any, fallback: string) => {
    const message = error?.response?.data?.message || fallback;
    setModal({
      visible: true,
      title: t("Кэшбэк"),
      message: Array.isArray(message) ? message.join(', ') : String(message),
    });
  };

  const loadData = useCallback(async () => {
    try {
      const response = await apiClient.get<PassengerCashback>('/promo/cashback');
      setData(response.data);
      setKaspiPhone((current) => current || formatPhoneInput(response.data.withdrawal.kaspiPhone || ''));
    } catch (error: any) {
      showError(error, t("Не удалось загрузить бонусы"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData().catch(() => null);
  }, [loadData]);

  const withdraw = async () => {
    if (!isCompletePhone(kaspiPhone)) {
      setModal({ visible: true, title: t("Номер Kaspi"), message: t("Введите номер полностью: +7 7XX XXX XX XX") });
      return;
    }
    setSending(true);
    try {
      const response = await apiClient.post('/promo/cashback/withdraw', { kaspiPhone: toE164(kaspiPhone) });
      setModal({
        visible: true,
        title: t("Заявка отправлена"),
        message: t("{0} ₸ переведём на Kaspi {1}. Придёт уведомление, когда деньги уйдут.", [
          Math.round(response.data.amount),
          formatPhoneInput(response.data.kaspiPhone),
        ]),
      });
      await loadData();
    } catch (error: any) {
      showError(error, t("Не получилось отправить заявку"));
    } finally {
      setSending(false);
    }
  };

  const promo = data?.promo;
  const withdrawal = data?.withdrawal;

  return (
    <FadeInScreen>
      <ServiceScreen asSheet loading={loading} accentColor={colors.accent} title={t("Бонусы")}>
        <View style={styles.card}>
          <Text style={styles.label}>{t("Бонусный баланс")}</Text>
          <Text style={styles.balance}>{Math.round(data?.balance ?? 0)} ₸</Text>
          {promo?.active ? (
            <Text style={styles.line}>
              {promo.cashbackLeft === 0
                ? t("Вы получили весь кэшбэк по акции")
                : promo.nextCashback
                  ? t("За следующую поездку вернём до {0} ₸", [Math.round(promo.cap)])
                  : t("Каждая 2-я поездка возвращает до {0} ₸", [Math.round(promo.cap)])}
            </Text>
          ) : null}
          {promo?.active ? (
            <Text style={styles.note}>{t("Осталось кэшбэков: {0} из {1}", [promo.cashbackLeft, promo.maxCashbacks])}</Text>
          ) : null}
        </View>

        {withdrawal?.pending ? (
          <View style={styles.pending}>
            <Ionicons name="time-outline" size={18} color={colors.accentText} />
            <Text style={styles.pendingText}>
              {t("Заявка на {0} ₸ отправлена. Переводим на Kaspi в течение дня, придёт уведомление.", [
                Math.round(withdrawal.pending.amount),
              ])}
            </Text>
          </View>
        ) : withdrawal?.canWithdraw ? (
          <View style={styles.card}>
            <Text style={styles.label}>{t("Номер Kaspi для перевода")}</Text>
            <TextInput
              style={styles.input}
              placeholder="+7 700 000 00 00"
              placeholderTextColor={colors.textTertiary}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              value={kaspiPhone}
              onChangeText={(text) => setKaspiPhone(formatPhoneInput(text))}
              accessibilityLabel={t("Номер Kaspi для перевода")}
            />
            <TouchableOpacity
              style={[styles.withdraw, sending && styles.withdrawBusy]}
              onPress={withdraw}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel={t("Вывести {0} тенге на Kaspi", [Math.round(data?.balance ?? 0)])}
            >
              <Ionicons name="wallet-outline" size={20} color={colors.onAccent} />
              <Text style={styles.withdrawText}>
                {sending ? t("Отправляем…") : t("Вывести {0} ₸ на Kaspi", [Math.round(data?.balance ?? 0)])}
              </Text>
            </TouchableOpacity>
          </View>
        ) : withdrawal && (data?.balance ?? 0) > 0 ? (
          <Text style={styles.hint}>{t("Вывести на Kaspi можно от {0} ₸", [Math.round(withdrawal.min)])}</Text>
        ) : null}

        {data && (data.underReview > 0 || data.paidTotal > 0) ? (
          <Text style={styles.hint}>
            {[
              data.underReview > 0 ? t("На проверке {0} ₸", [Math.round(data.underReview)]) : '',
              data.paidTotal > 0 ? t("Уже выплачено {0} ₸", [Math.round(data.paidTotal)]) : '',
            ]
              .filter(Boolean)
              .join('. ')}
          </Text>
        ) : null}

        {data && data.rides.length > 0 ? (
          <View style={[styles.card, styles.list]}>
            {data.rides.slice(0, 10).map((ride, index) => (
              <View key={ride.id} style={[styles.ride, index > 0 && styles.divider]}>
                <View style={styles.flex}>
                  <Text style={styles.rideAddress} numberOfLines={1}>
                    {ride.toAddress}
                  </Text>
                  <Text style={styles.rideMeta}>
                    {ride.finishedAt
                      ? new Date(ride.finishedAt).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })
                      : ''}
                    {' · '}
                    {ride.cashbackPayoutId
                      ? ride.cashbackPayoutId === withdrawal?.pending?.id
                        ? t("в заявке")
                        : t("выплачено")
                      : RIDE_STATUS[ride.promoState]}
                  </Text>
                </View>
                <Text style={[styles.rideSum, ride.promoState === 'CASHBACK_REJECTED' && styles.rideSumRejected]}>
                  +{Math.round(ride.promoCashback)} ₸
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.hint}>
          {t("Вы платите водителю полную цену, а мы возвращаем кэшбэк на бонусный баланс. Засчитываются поездки с адресами на карте, от 3 минут и от 500 м.")}
        </Text>

        <DarkAlertModal
          visible={modal.visible}
          title={modal.title}
          message={modal.message}
          onPrimary={() => setModal({ visible: false, title: '', message: '' })}
        />
      </ServiceScreen>
    </FadeInScreen>
  );
};

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: {
    backgroundColor: colors.sheetCard,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    padding: 18,
    marginBottom: 12,
  },
  list: { paddingVertical: 4 },
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  balance: { color: colors.successText, fontSize: 44, fontWeight: '900', letterSpacing: -1, marginTop: 2 },
  line: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 8 },
  note: { color: colors.sheetTextSecondary, fontSize: 12, fontWeight: '600', marginTop: 4 },
  hint: { color: colors.sheetTextSecondary, fontSize: 13, lineHeight: 18, paddingHorizontal: 4, marginBottom: 12 },
  input: {
    backgroundColor: colors.sheetRaised,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 16,
    paddingHorizontal: 16,
    minHeight: 52,
    marginTop: 8,
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
  },
  withdraw: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: colors.accent,
    marginTop: 12,
  },
  withdrawBusy: { opacity: 0.6 },
  withdrawText: { color: colors.onAccent, fontSize: 16, fontWeight: '800' },
  pending: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 14,
    backgroundColor: colors.sheetRaised,
    padding: 12,
    marginBottom: 12,
  },
  pendingText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  ride: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  rideAddress: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rideMeta: { color: colors.sheetTextSecondary, fontSize: 12, fontWeight: '600', marginTop: 2 },
  rideSum: { color: colors.successText, fontSize: 15, fontWeight: '800' },
  rideSumRejected: { color: colors.textTertiary, textDecorationLine: 'line-through' },
}));
