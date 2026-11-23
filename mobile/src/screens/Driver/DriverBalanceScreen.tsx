import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { ServiceScreen } from '../../components/ServiceScreen';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient } from '../../api/client';
import { DarkAlertModal } from '../../components/DarkAlertModal';
import { colors, themed } from '../../theme/colors';
import { extractNationalDigits, formatPhoneInput } from '../../utils/phone';
import { FadeInScreen } from '../../components/FadeInScreen';
import { HalykPayoutSheet, type HalykPayoutResult } from '../../components/Driver/HalykPayoutSheet';
import { CardBindSheet, type CardBindResult } from '../../components/Driver/CardBindSheet';
import { t } from '../../i18n';

type Props = NativeStackScreenProps<RootStackParamList, 'DriverBalance'>;

type TopUpInfo = {
  balance: number;
  canGoOnline: boolean;
  title: string;
  recipient: string;
  requisites: string;
  note: string;
  /** The driver's phone, to write in the Kaspi transfer comment. */
  transferComment?: string;
};

/** Free ride promo money Zhetysu Go owes the driver. */
type PromoPayouts = {
  due: number;
  underReview: number;
  paidTotal: number;
  rides: Array<{
    id: string;
    finishedAt: string | null;
    toAddress: string;
    promoState: 'FREE_DONE' | 'FREE_REVIEW' | 'FREE_REJECTED';
    promoDiscount: number;
    promoPayoutId: string | null;
  }>;
  /** Missing on an older server, which pays on Mondays without requests. */
  withdrawal?: {
    min: number;
    pending: { id: string; amount: number; createdAt: string } | null;
    /** True when the money goes out through Halyk right away, no office. */
    online?: boolean;
    /** card: to the card bound once (ForteBank); page: Halyk's page each time. */
    method?: 'card' | 'page' | null;
    card?: { last4: string | null; brand: string | null } | null;
  };
  /** Today's ride bonus; null while the bonus is off. Missing on an older server. */
  bonus?: {
    perRide: number;
    maxRidesPerDay: number;
    dailyTarget: number;
    dailyTargetBonus: number;
    ridesToday: number;
    earnedToday: number;
    weekPoolLeft: number;
    endsAt: string | null;
  } | null;
};

const PROMO_RIDE_STATUS: Record<PromoPayouts['rides'][number]['promoState'], string> = themed(() => ({
  FREE_DONE: t("к выплате"),
  FREE_REVIEW: t("на проверке"),
  FREE_REJECTED: t("отказано"),
}));

const BonusCard: React.FC<{ bonus: NonNullable<PromoPayouts['bonus']> }> = ({ bonus }) => {
  const paidRides = Math.min(bonus.ridesToday, bonus.maxRidesPerDay);
  const toTarget = Math.max(0, bonus.dailyTarget - bonus.ridesToday);
  const targetShare = bonus.dailyTarget > 0 ? Math.min(1, bonus.ridesToday / bonus.dailyTarget) : 0;
  return (
    <View style={styles.card} accessible>
      <Text style={styles.label}>{t("Бонус сегодня")}</Text>
      <Text style={styles.promoDue}>+{Math.round(bonus.earnedToday)} ₸</Text>
      <Text style={styles.bonusLine}>{t("+{0} ₸ за поездку: {1} из {2}", [Math.round(bonus.perRide), paidRides, bonus.maxRidesPerDay])}</Text>
      {bonus.dailyTarget > 0 ? (
        <>
          <Text style={styles.bonusLine}>
            {toTarget === 0
              ? t("+{0} ₸ за {1} поездок получен", [Math.round(bonus.dailyTargetBonus), bonus.dailyTarget])
              : t("+{0} ₸ за {1} поездок: осталось {2}", [Math.round(bonus.dailyTargetBonus), bonus.dailyTarget, toTarget])}
          </Text>
          <View style={styles.bonusTrack}>
            <View style={[styles.bonusFill, { width: `${Math.round(targetShare * 100)}%` }]} />
          </View>
          <Text style={styles.bonusCount}>{t("{0} из {1} поездок", [bonus.ridesToday, bonus.dailyTarget])}</Text>
        </>
      ) : null}
      <Text style={styles.promoNote}>
        {bonus.weekPoolLeft > 0
          ? t("В общем фонде на эту неделю осталось {0} ₸", [Math.round(bonus.weekPoolLeft)])
          : t("Фонд бонусов на эту неделю закончился, новый с понедельника")}
        {t(". Засчитываются поездки с адресами на карте, от 3 минут и от 500 м")}</Text>
    </View>
  );
};

export const DriverBalanceScreen: React.FC<Props> = () => {
  const [loading, setLoading] = useState(true);
  const [topUpInfo, setTopUpInfo] = useState<TopUpInfo | null>(null);
  const [promo, setPromo] = useState<PromoPayouts | null>(null);
  const [modal, setModal] = useState({ visible: false, title: '', message: '' });
  const [copied, setCopied] = useState<'kaspi' | 'comment' | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [halykOpen, setHalykOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const isCard = promo?.withdrawal?.method === 'card';
  const boundCard = promo?.withdrawal?.card ?? null;
  const cardMask = boundCard?.last4 ? `•••• ${boundCard.last4}` : '';

  // Copied as plain digits, the way people type a number into a comment.
  const commentDigits = topUpInfo?.transferComment
    ? `8${extractNationalDigits(topUpInfo.transferComment)}`
    : '';
  // The number to send money to, picked out of the requisites line
  // ("Kaspi: +7 776 741 5410 Темірхан А.").
  const kaspiNumber = (topUpInfo?.requisites || '').match(/\+?[78][\d\s()-]{9,}\d/)?.[0]?.trim() || '';
  const kaspiName = (topUpInfo?.requisites || '').replace(kaspiNumber, '').replace(/^\s*Kaspi:?\s*/i, '').trim();
  const copy = (what: 'kaspi' | 'comment', text: string) => {
    Clipboard.setStringAsync(text)
      .then(() => setCopied(what))
      .catch(() => null);
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [response, promoResponse] = await Promise.all([
        apiClient.get('/drivers/top-up-info'),
        // An older server has no promo; the screen works without it.
        apiClient.get('/drivers/promo-payouts').catch(() => null),
      ]);
      setTopUpInfo(response.data);
      setPromo(promoResponse?.data ?? null);
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не удалось загрузить баланс");
      setModal({
        visible: true,
        title: t("Ошибка"),
        message: Array.isArray(message) ? message.join(', ') : String(message),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData().catch(() => null);
  }, [loadData]);

  const requestWithdrawal = async () => {
    setWithdrawing(true);
    try {
      if (isCard && !boundCard) {
        // First the card, then the money: the request waits for it.
        setCardOpen(true);
        return;
      }
      const { data } = await apiClient.post('/drivers/promo-payouts/withdraw');
      if (isCard) {
        await sendToCard();
        return;
      }
      if (promo?.withdrawal?.online) {
        await loadData();
        setHalykOpen(true);
        return;
      }
      setModal({
        visible: true,
        title: t("Заявка отправлена"),
        message: t("{0} ₸ переведём вам на карту. Придёт уведомление, когда деньги уйдут.", [Math.round(data.amount)]),
      });
      await loadData();
    } catch (error: any) {
      const message = error?.response?.data?.message || t("Не получилось отправить заявку");
      setModal({
        visible: true,
        title: t("Вывод"),
        message: Array.isArray(message) ? message.join(', ') : String(message),
      });
    } finally {
      setWithdrawing(false);
    }
  };

  /** One tap: the open request goes to the bound card; the answer is the bank's. */
  const sendToCard = async () => {
    setWithdrawing(true);
    try {
      const { data } = await apiClient.post<HalykPayoutResult>('/drivers/promo-payouts/card-withdraw');
      showPayoutResult(data, t('ForteBank проводит перевод. Придёт уведомление, когда деньги уйдут.'));
    } catch (error: any) {
      const message = error?.response?.data?.message || t('Не получилось отправить заявку');
      setModal({ visible: true, title: t('Вывод'), message: Array.isArray(message) ? message.join(', ') : String(message) });
    } finally {
      setWithdrawing(false);
      loadData().catch(() => null);
    }
  };

  const onCardBound = (result: CardBindResult | null) => {
    setCardOpen(false);
    loadData().catch(() => null);
    if (result?.state === 'BOUND') {
      setModal({
        visible: true,
        title: t('Карта привязана'),
        message: t('Теперь деньги выводятся на карту {0} одной кнопкой.', [result.card?.last4 ? `•••• ${result.card.last4}` : '']),
      });
    } else if (result?.state === 'FAILED') {
      setModal({
        visible: true,
        title: t('Карта не привязалась'),
        message: t('{0}Проверьте карту и попробуйте ещё раз.', [result.reason ? `${result.reason}. ` : '']),
      });
    }
  };

  const showPayoutResult = (result: HalykPayoutResult, pendingText: string) => {
    const card = result.cardMask ? t(" на карту {0}", [result.cardMask.slice(-4).padStart(8, '•')]) : t(" на карту");
    setModal(
      result.state === 'PAID'
        ? { visible: true, title: t("Деньги отправлены"), message: t("{0} ₸ ушли{1}. Обычно приходят за пару минут.", [Math.round(result.amount), card]) }
        : result.state === 'PENDING'
          ? { visible: true, title: t("Выплата обрабатывается"), message: pendingText }
          : {
              visible: true,
              title: t("Выплата не прошла"),
              message: t("{0}Проверьте карту и попробуйте ещё раз.", [result.reason ? `${result.reason}. ` : '']),
            },
    );
  };

  const onHalykDone = (result: HalykPayoutResult | null, declined: boolean) => {
    setHalykOpen(false);
    loadData().catch(() => null);
    // Halyk turned the card down without recording a transfer.
    if (declined && (!result || result.state === 'NOT_STARTED')) {
      setModal({
        visible: true,
        title: t("Выплата не прошла"),
        message: t("Банк отклонил перевод. Проверьте номер карты или попробуйте другую карту."),
      });
      return;
    }
    if (!result || result.state === 'NOT_STARTED') {
      return;
    }
    showPayoutResult(result, t("Halyk проводит перевод. Придёт уведомление, когда деньги уйдут."));
  };

  const ready = Boolean(topUpInfo?.canGoOnline);
  const CopyButton: React.FC<{ what: 'kaspi' | 'comment'; text: string; label: string; accent?: boolean }> = ({
    what,
    text,
    label,
    accent,
  }) => (
    <TouchableOpacity
      style={[styles.copy, accent && styles.copyAccent]}
      onPress={() => copy(what, text)}
      accessibilityRole="button"
      accessibilityLabel={copied === what ? t("Скопировано") : label}
    >
      <Ionicons
        name={copied === what ? 'checkmark' : 'copy-outline'}
        size={20}
        color={accent ? colors.onAccent : colors.text}
      />
    </TouchableOpacity>
  );

  return (
    <FadeInScreen>
      <ServiceScreen asSheet loading={loading} accentColor={colors.accent} title={t("Баланс")}>
        <View style={styles.card}>
          <Text style={styles.label}>{t("На балансе")}</Text>
          <Text style={styles.balance}>{Math.round(Number(topUpInfo?.balance ?? 0))} ₸</Text>
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: ready ? colors.successBright : colors.warning }]} />
            <Text style={[styles.statusText, { color: ready ? colors.successText : colors.warningText }]}>
              {ready ? t("Можно выходить на линию") : t("Пополните баланс, чтобы выйти на линию")}
            </Text>
          </View>
        </View>

        {promo?.bonus ? <BonusCard bonus={promo.bonus} /> : null}

        {promo && (promo.due > 0 || promo.underReview > 0 || promo.rides.length > 0 || promo.withdrawal?.pending) ? (
          <View style={styles.card}>
            <Text style={styles.label}>{t("Заработано: бонусы и бесплатные поездки")}</Text>
            <Text style={styles.promoDue}>{Math.round(promo.due)} ₸</Text>
            {promo.withdrawal ? (
              <>
                {promo.withdrawal.pending && promo.withdrawal.online ? (
                  <TouchableOpacity
                    style={styles.withdraw}
                    onPress={() => (isCard ? (boundCard ? sendToCard() : setCardOpen(true)) : setHalykOpen(true))}
                    disabled={withdrawing}
                    accessibilityRole="button"
                    accessibilityLabel={t("Получить {0} тенге на карту", [Math.round(promo.withdrawal.pending.amount)])}
                  >
                    <Ionicons name="card-outline" size={20} color={colors.onAccent} />
                    <Text style={styles.withdrawText}>
                      {withdrawing
                        ? t("Отправляем…")
                        : t("Получить {0} ₸ на карту", [Math.round(promo.withdrawal.pending.amount)]) + (cardMask ? ` ${cardMask}` : '')}
                    </Text>
                  </TouchableOpacity>
                ) : promo.withdrawal.pending ? (
                  <View style={styles.pending}>
                    <Ionicons name="time-outline" size={18} color={colors.accentText} />
                    <Text style={styles.pendingText}>{t("Заявка на вывод {0} ₸ отправлена. Придёт уведомление, когда деньги уйдут на карту.", [Math.round(promo.withdrawal.pending.amount)])}</Text>
                  </View>
                ) : promo.due >= promo.withdrawal.min && promo.due > 0 ? (
                  <TouchableOpacity
                    style={[styles.withdraw, withdrawing && styles.withdrawBusy]}
                    onPress={requestWithdrawal}
                    disabled={withdrawing}
                    accessibilityRole="button"
                    accessibilityLabel={t("Вывести {0} тенге на карту", [Math.round(promo.due)])}
                  >
                    <Ionicons name="card-outline" size={20} color={colors.onAccent} />
                    <Text style={styles.withdrawText}>
                      {withdrawing
                        ? t("Отправляем…")
                        : t("Вывести {0} ₸ на карту", [Math.round(promo.due)]) + (cardMask ? ` ${cardMask}` : '')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {isCard ? (
                  <TouchableOpacity
                    style={styles.cardRow}
                    onPress={() => setCardOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel={boundCard ? t('Сменить карту для выплат') : t('Привязать карту для выплат')}
                  >
                    <Ionicons name="card-outline" size={18} color={colors.accentText} />
                    <Text style={styles.cardRowText}>
                      {boundCard ? t('Карта для выплат: {0}', [cardMask]) : t('Привязать карту для выплат')}
                    </Text>
                    <Text style={styles.cardRowAction}>{boundCard ? t('Сменить') : t('Привязать')}</Text>
                  </TouchableOpacity>
                ) : null}
                <Text style={styles.promoNote}>
                  {!promo.withdrawal.pending && promo.due < promo.withdrawal.min
                    ? t("Вывести можно от {0} ₸", [Math.round(promo.withdrawal.min)])
                    : t("Деньги начисляются сразу после поездки")}
                  {promo.underReview > 0 ? t(". На проверке ещё {0} ₸", [Math.round(promo.underReview)]) : ''}
                  {promo.paidTotal > 0 ? t(". Уже выплачено {0} ₸", [Math.round(promo.paidTotal)]) : ''}
                </Text>
              </>
            ) : (
              <Text style={styles.promoNote}>
                {t("Переводим на ваш Kaspi по понедельникам")}{promo.underReview > 0 ? t(". На проверке ещё {0} ₸", [Math.round(promo.underReview)]) : ''}
                {promo.paidTotal > 0 ? t(". Уже выплачено {0} ₸", [Math.round(promo.paidTotal)]) : ''}
              </Text>
            )}
            {promo.rides.slice(0, 5).map((ride) => (
              <View key={ride.id} style={[styles.promoRide, styles.stepDivider]}>
                <View style={styles.flex}>
                  <Text style={styles.promoRideAddress} numberOfLines={1}>
                    {ride.toAddress}
                  </Text>
                  <Text style={styles.promoRideMeta}>
                    {ride.finishedAt
                      ? new Date(ride.finishedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
                      : ''}
                    {' · '}
                    {ride.promoPayoutId
                      ? ride.promoPayoutId === promo.withdrawal?.pending?.id
                        ? t("в заявке")
                        : t("выплачено")
                      : PROMO_RIDE_STATUS[ride.promoState]}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.promoRideSum,
                    ride.promoState === 'FREE_REJECTED' && styles.promoRideSumRejected,
                  ]}
                >
                  {Math.round(ride.promoDiscount)} ₸
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.section}>{topUpInfo?.title || t("Пополнить через Kaspi")}</Text>
        <View style={[styles.card, styles.steps]}>
          <View style={styles.step}>
            <Text style={styles.stepNo}>1</Text>
            <View style={styles.flex}>
              <Text style={styles.stepTitle}>{t("Переведите на номер")}</Text>
              <Text style={styles.stepValue} selectable>{kaspiNumber || topUpInfo?.requisites || '—'}</Text>
            </View>
            {kaspiNumber ? (
              <CopyButton what="kaspi" text={kaspiNumber.replace(/[^\d+]/g, '')} label={t("Скопировать номер Kaspi")} />
            ) : null}
          </View>
          {commentDigits ? (
            <View style={[styles.step, styles.stepDivider]}>
              <Text style={styles.stepNo}>2</Text>
              <View style={styles.flex}>
                <Text style={styles.stepTitle}>{t("В комментарии напишите свой")}</Text>
                <Text style={styles.stepValue} selectable>{formatPhoneInput(commentDigits)}</Text>
              </View>
              <CopyButton what="comment" text={commentDigits} label={t("Скопировать свой номер")} accent />
            </View>
          ) : null}
          <View style={[styles.step, styles.stepDivider]}>
            <Text style={styles.stepNo}>{commentDigits ? 3 : 2}</Text>
            <Text style={[styles.stepTitle, styles.flex]}>{t("Администратор зачислит после проверки")}</Text>
          </View>
        </View>
        <Text style={styles.note}>
          {[topUpInfo?.recipient || kaspiName ? `Получатель: ${topUpInfo?.recipient || kaspiName}.` : '', topUpInfo?.note || '']
            .filter(Boolean)
            .join(' ')}
        </Text>

        <HalykPayoutSheet visible={halykOpen} onDone={onHalykDone} />
        <CardBindSheet visible={cardOpen} onDone={onCardBound} />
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
  label: { color: colors.sheetTextSecondary, fontSize: 13, fontWeight: '600' },
  balance: { color: colors.text, fontSize: 44, fontWeight: '900', letterSpacing: -1, marginTop: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
  section: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 4, marginBottom: 10 },
  steps: { paddingVertical: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  stepDivider: { borderTopWidth: 1, borderTopColor: colors.sheetBorder },
  stepNo: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.sheetRaised,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 30,
    overflow: 'hidden',
  },
  stepTitle: { color: colors.sheetTextSecondary, fontSize: 14, fontWeight: '600' },
  stepValue: { color: colors.text, fontSize: 19, fontWeight: '800', marginTop: 2 },
  copy: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyAccent: { backgroundColor: colors.accent },
  bonusLine: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 8 },
  bonusTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.sheetRaised,
    marginTop: 8,
    overflow: 'hidden',
  },
  bonusFill: { height: 8, borderRadius: 4, backgroundColor: colors.successBright },
  bonusCount: { color: colors.sheetTextSecondary, fontSize: 12, fontWeight: '600', marginTop: 4 },
  promoDue: { color: colors.successText, fontSize: 32, fontWeight: '900', marginTop: 2 },
  promoNote: { color: colors.sheetTextSecondary, fontSize: 13, lineHeight: 18, marginTop: 4, marginBottom: 6 },
  promoRide: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  promoRideAddress: { color: colors.text, fontSize: 14, fontWeight: '700' },
  promoRideMeta: { color: colors.sheetTextSecondary, fontSize: 12, fontWeight: '600', marginTop: 2 },
  promoRideSum: { color: colors.text, fontSize: 15, fontWeight: '800' },
  promoRideSumRejected: { color: colors.textTertiary, textDecorationLine: 'line-through' },
  note: { color: colors.sheetTextSecondary, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  withdraw: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: colors.accent,
    marginTop: 12,
    marginBottom: 4,
  },
  withdrawBusy: { opacity: 0.6 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, minHeight: 44 },
  cardRowText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  cardRowAction: { color: colors.accentText, fontSize: 14, fontWeight: '800' },
  withdrawText: { color: colors.onAccent, fontSize: 16, fontWeight: '800' },
  pending: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 14,
    backgroundColor: colors.sheetRaised,
    padding: 12,
    marginTop: 12,
    marginBottom: 4,
  },
  pendingText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
}));
