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
import { colors } from '../../theme/colors';
import { extractNationalDigits, formatPhoneInput } from '../../utils/phone';
import { FadeInScreen } from '../../components/FadeInScreen';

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

export const DriverBalanceScreen: React.FC<Props> = () => {
  const [loading, setLoading] = useState(true);
  const [topUpInfo, setTopUpInfo] = useState<TopUpInfo | null>(null);
  const [modal, setModal] = useState({ visible: false, title: '', message: '' });
  const [copied, setCopied] = useState<'kaspi' | 'comment' | null>(null);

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
      const response = await apiClient.get('/drivers/top-up-info');
      setTopUpInfo(response.data);
    } catch (error: any) {
      const message = error?.response?.data?.message || 'Не удалось загрузить баланс';
      setModal({
        visible: true,
        title: 'Ошибка',
        message: Array.isArray(message) ? message.join(', ') : String(message),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData().catch(() => null);
  }, [loadData]);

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
      accessibilityLabel={copied === what ? 'Скопировано' : label}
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
      <ServiceScreen asSheet loading={loading} accentColor={colors.accent} title="Баланс">
        <View style={styles.card}>
          <Text style={styles.label}>На балансе</Text>
          <Text style={styles.balance}>{Math.round(Number(topUpInfo?.balance ?? 0))} ₸</Text>
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: ready ? colors.successBright : colors.warning }]} />
            <Text style={[styles.statusText, { color: ready ? colors.successText : colors.warningText }]}>
              {ready ? 'Можно выходить на линию' : 'Пополните баланс, чтобы выйти на линию'}
            </Text>
          </View>
        </View>

        <Text style={styles.section}>{topUpInfo?.title || 'Пополнить через Kaspi'}</Text>
        <View style={[styles.card, styles.steps]}>
          <View style={styles.step}>
            <Text style={styles.stepNo}>1</Text>
            <View style={styles.flex}>
              <Text style={styles.stepTitle}>Переведите на номер</Text>
              <Text style={styles.stepValue} selectable>{kaspiNumber || topUpInfo?.requisites || '—'}</Text>
            </View>
            {kaspiNumber ? (
              <CopyButton what="kaspi" text={kaspiNumber.replace(/[^\d+]/g, '')} label="Скопировать номер Kaspi" />
            ) : null}
          </View>
          {commentDigits ? (
            <View style={[styles.step, styles.stepDivider]}>
              <Text style={styles.stepNo}>2</Text>
              <View style={styles.flex}>
                <Text style={styles.stepTitle}>В комментарии напишите свой</Text>
                <Text style={styles.stepValue} selectable>{formatPhoneInput(commentDigits)}</Text>
              </View>
              <CopyButton what="comment" text={commentDigits} label="Скопировать свой номер" accent />
            </View>
          ) : null}
          <View style={[styles.step, styles.stepDivider]}>
            <Text style={styles.stepNo}>{commentDigits ? 3 : 2}</Text>
            <Text style={[styles.stepTitle, styles.flex]}>Администратор зачислит после проверки</Text>
          </View>
        </View>
        <Text style={styles.note}>
          {[topUpInfo?.recipient || kaspiName ? `Получатель: ${topUpInfo?.recipient || kaspiName}.` : '', topUpInfo?.note || '']
            .filter(Boolean)
            .join(' ')}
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

const styles = StyleSheet.create({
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
  note: { color: colors.sheetTextSecondary, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
});
