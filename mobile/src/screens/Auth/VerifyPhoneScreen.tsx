import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../../theme/Typography';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient, setAuthToken } from '../../api/client';
import { saveAuth } from '../../storage/authStorage';
import { registerPushToken } from '../../utils/notifications';
import { extractApiError } from '../../utils/apiError';
import { colors, themed } from '../../theme/colors';
import { formatPhoneInput } from '../../utils/phone';
import { Ionicons } from '@expo/vector-icons';
import { t } from '../../i18n';

/** Matches the backend rate limit of 5 resend requests per minute. */
const RESEND_COOLDOWN_SECONDS = 30;

type Props = NativeStackScreenProps<RootStackParamList, 'VerifyPhone'>;

function routeAfterAuth(role: string) {
  if (role === 'DRIVER' || role === 'DRIVER_TAXI' || role === 'COURIER' || role === 'DRIVER_INTERCITY') {
    return 'DriverHome' as const;
  }
  if (role === 'MERCHANT') {
    return 'MerchantDashboard' as const;
  }
  return 'PassengerHome' as const;
}

export const VerifyPhoneScreen: React.FC<Props> = ({ navigation, route }) => {
  const { flow, sessionId, phone, telegramBotUrl, debugCode, sms } = route.params;
  // SMS first when the server sent one; Telegram is the way out if it never comes.
  const [smsMode, setSmsMode] = useState(sms === true);
  const [code, setCode] = useState('');
  const codeRef = useRef<TextInput>(null);
  const [botUrl, setBotUrl] = useState<string | null>(telegramBotUrl);
  const [localDebugCode, setLocalDebugCode] = useState<string | undefined>(debugCode);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }

    const timer = setTimeout(() => setResendCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const title = useMemo(
    () =>
      smsMode
        ? t("Введите код из SMS")
        : flow === 'REGISTER'
          ? t("Подтвердите номер в Telegram")
          : t("Подтвердите вход в Telegram"),
    [flow, smsMode],
  );

  const completePath = flow === 'REGISTER' ? '/auth/register/complete' : '/auth/login/complete';

  const finishAuth = useCallback(async (verificationToken: string) => {
    const completeResponse = await apiClient.post(completePath, {
      verificationToken,
    });

    const { accessToken, refreshToken, user } = completeResponse.data;
    setAuthToken(accessToken);
    await saveAuth({
      accessToken,
      refreshToken,
      role: user.role,
      userId: user.id,
    });
    // Not awaited, for the same reason as on the login screen: the
    // permission dialog and Expo's token service must not hold up entry.
    void registerPushToken().catch(() => null);

    const nextRoute = routeAfterAuth(user.role);
    if (nextRoute === 'PassengerHome') {
      navigation.reset({
        index: 0,
        routes: [{ name: 'PassengerHome', params: {} }],
      });
      return;
    }

    navigation.reset({
      index: 0,
      routes: [{ name: nextRoute as 'DriverHome' | 'MerchantDashboard' }],
    });
  }, [completePath, navigation]);

  const checkVerificationStatus = async (silent = false) => {
    if (!silent) {
      setCheckingStatus(true);
      setError(null);
    }

    try {
      const statusResponse = await apiClient.post('/auth/verification-status', { sessionId });
      if (statusResponse.data?.verified && statusResponse.data?.verificationToken) {
        setSubmitting(true);
        await finishAuth(statusResponse.data.verificationToken);
        return;
      }

      if (!silent) {
        setError(
          t("Подтверждение пока не пришло. Откройте бота и нажмите там «Поделиться номером»."),
        );
      }
    } catch (e: any) {
      if (!silent) {
        setError(extractApiError(e, t("Не удалось проверить статус подтверждения")));
      }
    } finally {
      if (!silent) {
        setCheckingStatus(false);
      }
      setSubmitting(false);
    }
  };

  useEffect(() => {
    let active = true;

    const timer = setInterval(() => {
      void (async () => {
        if (!active) {
          return;
        }

        try {
          const statusResponse = await apiClient.post('/auth/verification-status', { sessionId });
          if (statusResponse.data?.verified && statusResponse.data?.verificationToken) {
            active = false;
            setSubmitting(true);
            await finishAuth(statusResponse.data.verificationToken);
          }
        } catch {
          // Ignore polling errors and let the manual button show a visible error.
        } finally {
          if (active) {
            setSubmitting(false);
          }
        }
      })();
    }, 4000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [sessionId, finishAuth]);

  const submitCode = async (value: string) => {
    if (value.length !== 6 || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await apiClient.post('/auth/verify-code', { sessionId, code: value });
      await finishAuth(response.data.verificationToken);
    } catch (e: any) {
      setError(extractApiError(e, t("Не удалось проверить код")));
      setCode('');
      codeRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  };

  const onCodeChange = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6) {
      void submitCode(digits);
    }
  };

  const handleComplete = async () => {
    setSubmitting(true);
    setError(null);
    await checkVerificationStatus();
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    try {
      const response = await apiClient.post('/auth/otp/resend', { sessionId });
      if (!botUrl && response.data?.telegramBotUrl) {
        setBotUrl(response.data.telegramBotUrl);
      }
      if (response.data?.debugCode) {
        setLocalDebugCode(response.data.debugCode);
      }
      if (smsMode && response.data?.sms === false) {
        // No SMS this time (limit or a provider failure): Telegram instead.
        setSmsMode(false);
        setError(t("SMS сейчас не отправить. Подтвердите номер через Telegram."));
      }
      setCode('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (e: any) {
      setError(extractApiError(e, t("Не удалось отправить запрос снова")));
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel={t("Назад")}
          >
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </TouchableOpacity>

          <View style={styles.spacer} />

          <View style={styles.hero}>
            <View style={styles.tgCircle}>
              <Ionicons name={smsMode ? 'chatbubble-ellipses' : 'paper-plane'} size={34} color={colors.accent} />
            </View>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.phoneValue}>{formatPhoneInput(phone)}</Text>
          </View>

          {smsMode ? (
            <>
              <TextInput
                ref={codeRef}
                style={styles.codeInput}
                value={code}
                onChangeText={onCodeChange}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                maxLength={6}
                autoFocus
                editable={!submitting}
                placeholder="••••••"
                placeholderTextColor={colors.textTertiary}
                accessibilityLabel={t("Код из SMS")}
              />
              {localDebugCode ? <Text style={styles.debugText}>{t("Тестовый код: {0}", [localDebugCode])}</Text> : null}
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <TouchableOpacity
                style={[styles.primaryButton, (code.length !== 6 || submitting) && styles.primaryButtonDisabled]}
                onPress={() => void submitCode(code)}
                disabled={code.length !== 6 || submitting}
                accessibilityRole="button"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Text style={styles.primaryButtonText}>{t("Войти")}</Text>
                )}
              </TouchableOpacity>
              <Pressable onPress={handleResend} disabled={resending || resendCooldown > 0} style={styles.linkRow}>
                <Text style={styles.linkText}>
                  {resending
                    ? t("Отправляем…")
                    : resendCooldown > 0
                      ? t("Отправить ещё раз через {0} с", [resendCooldown])
                      : t("Отправить код ещё раз")}
                </Text>
              </Pressable>
              {botUrl ? (
                <Pressable
                  onPress={() => {
                    setSmsMode(false);
                    setError(null);
                  }}
                  style={styles.linkRow}
                  accessibilityRole="button"
                >
                  <Text style={styles.linkText}>{t("Не приходит SMS? Подтвердить через Telegram")}</Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <>
            <View style={styles.card}>
              <View style={styles.step}>
                <Text style={styles.stepNo}>1</Text>
                <Text style={styles.stepText}>{t("Откройте Telegram кнопкой ниже")}</Text>
              </View>
              <View style={[styles.step, styles.stepDivider]}>
                <Text style={styles.stepNo}>2</Text>
                <Text style={styles.stepText}>{t("Нажмите «Поделиться номером»")}</Text>
              </View>
            </View>

            {localDebugCode ? <Text style={styles.debugText}>{t("Тестовый код: {0}", [localDebugCode])}</Text> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}

            {botUrl ? (
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={() => Linking.openURL(botUrl).catch(() => null)}
                accessibilityRole="button"
              >
                <Text style={styles.primaryButtonText}>{t("Открыть Telegram")}</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.waitingRow}
              onPress={handleComplete}
              disabled={submitting || checkingStatus}
              accessibilityRole="button"
              accessibilityLabel={t("Проверить подтверждение сейчас")}
            >
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.waitingText}>
                {submitting || checkingStatus ? t("Проверяем…") : t("Ждём подтверждения · проверить")}
              </Text>
            </TouchableOpacity>

            <Pressable onPress={handleResend} disabled={resending || resendCooldown > 0}>
              <Text style={styles.linkText}>
                {resending
                  ? t("Отправляем…")
                  : resendCooldown > 0
                    ? t("Отправить ещё раз через {0} с", [resendCooldown])
                    : t("Отправить запрос ещё раз")}
              </Text>
            </Pressable>
            </>
          )}
          <View style={styles.spacerBottom} />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
};

const styles = themed(() => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.sheet },
  container: { flex: 1, backgroundColor: colors.sheet },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 32 },
  spacer: { flex: 1, minHeight: 24 },
  spacerBottom: { flex: 1.2, minHeight: 24 },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
  },
  hero: { marginBottom: 18 },
  tgCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.accentSurface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: { color: colors.text, fontSize: 30, lineHeight: 35, fontWeight: '900' },
  phoneValue: { color: colors.sheetTextSecondary, fontSize: 17, fontWeight: '700', marginTop: 8 },
  card: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 24,
    paddingHorizontal: 16,
  },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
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
  stepText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  debugText: { color: colors.warningText, fontSize: 13, marginTop: 12, fontWeight: '700' },
  error: { color: colors.dangerTextStrong, fontSize: 14, marginTop: 12 },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 20,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  primaryButtonText: { color: colors.onAccent, fontSize: 17, fontWeight: '900' },
  primaryButtonDisabled: { opacity: 0.5 },
  codeInput: {
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
    borderRadius: 20,
    minHeight: 68,
    color: colors.text,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 10,
    textAlign: 'center',
  },
  linkRow: { minHeight: 44, justifyContent: 'center' },
  waitingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 48,
    marginTop: 10,
  },
  waitingText: { color: colors.sheetTextSecondary, fontSize: 15, fontWeight: '600' },
  linkText: { color: colors.sheetTextSecondary, fontSize: 14, fontWeight: '600', textAlign: 'center', marginTop: 4 },
}));
