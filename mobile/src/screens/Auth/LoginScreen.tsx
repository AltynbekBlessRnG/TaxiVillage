import React, { useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { TouchableOpacity } from '../../components/Touchable';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { apiClient, setAuthToken } from '../../api/client';
import { saveAuth } from '../../storage/authStorage';
import { registerPushToken } from '../../utils/notifications';
import { AuthScreenLayout } from '../../components/AuthScreenLayout';
import { formatPhoneInput, isCompletePhone, toE164 } from '../../utils/phone';
import { extractApiError } from '../../utils/apiError';
import { colors } from '../../theme/colors';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

type Role = 'PASSENGER' | 'DRIVER' | 'MERCHANT';

const ROLES: Array<{ value: Role; label: string }> = [
  { value: 'PASSENGER', label: 'Пассажир' },
  { value: 'DRIVER', label: 'Водитель' },
  { value: 'MERCHANT', label: 'Заведение' },
];

// Store-review accounts can't confirm a number in Telegram, so these alone
// still sign in with a password.
const REVIEW_PHONES = String(process.env.EXPO_PUBLIC_APP_REVIEW_PHONES || '')
  .split(',')
  .map((value) => value.replace(/\D/g, ''))
  .filter(Boolean);

function homeRouteFor(role: string): 'DriverHome' | 'MerchantDashboard' | 'PassengerHome' {
  if (['DRIVER', 'DRIVER_TAXI', 'COURIER', 'DRIVER_INTERCITY'].includes(role)) {
    return 'DriverHome';
  }
  return role === 'MERCHANT' ? 'MerchantDashboard' : 'PassengerHome';
}

/**
 * One screen for signing in and signing up: the phone number, confirmed in
 * Telegram, is the whole account. A new number is asked for a name on the
 * same screen; nobody invents or remembers a password.
 */
export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<Role>('PASSENGER');
  const [password, setPassword] = useState('');
  const [isNewUser, setIsNewUser] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<'phone' | 'name' | 'password' | null>(null);
  const nameInputRef = useRef<TextInput>(null);

  const isReviewPhone = isCompletePhone(phone)
    && REVIEW_PHONES.includes(toE164(phone).replace(/\D/g, ''));

  const canSubmit = isCompletePhone(phone)
    && (!isNewUser || fullName.trim().length > 0)
    && (!isReviewPhone || password.length > 0);

  const onPhoneChange = (text: string) => {
    setPhone(formatPhoneInput(text));
    // A different number may belong to someone who already has an account.
    if (isNewUser) {
      setIsNewUser(false);
    }
    setError(null);
  };

  const reviewLogin = async (e164Phone: string) => {
    const response = await apiClient.post('/auth/review-login', { phone: e164Phone, password });
    const { accessToken, refreshToken, user } = response.data;
    setAuthToken(accessToken);
    await saveAuth({ accessToken, refreshToken, role: user.role, userId: user.id });
    // Not awaited: it asks for the notification permission, and the
    // navigator registers the token on its own once the session exists.
    void registerPushToken().catch(() => null);
    const routeName = homeRouteFor(user.role);
    navigation.reset({
      index: 0,
      routes: routeName === 'PassengerHome'
        ? [{ name: 'PassengerHome', params: {} }]
        : [{ name: routeName }],
    });
  };

  const handleContinue = async () => {
    if (!isCompletePhone(phone)) {
      setError('Введите номер полностью: +7 700 000 00 00');
      return;
    }
    if (isNewUser && !fullName.trim()) {
      setError('Напишите, как вас зовут');
      nameInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError(null);
    const e164Phone = toE164(phone);
    try {
      if (isReviewPhone) {
        await reviewLogin(e164Phone);
        return;
      }

      const response = await apiClient.post('/auth/phone/start', {
        phone: e164Phone,
        ...(isNewUser ? { fullName: fullName.trim(), role } : {}),
      });

      if (response.data?.needsName) {
        setIsNewUser(true);
        setTimeout(() => nameInputRef.current?.focus(), 350);
        return;
      }

      navigation.navigate('VerifyPhone', {
        flow: response.data.flow === 'REGISTER' ? 'REGISTER' : 'LOGIN',
        sessionId: response.data.sessionId,
        phone: e164Phone,
        telegramBotUrl: response.data.telegramBotUrl ?? null,
        debugCode: response.data.debugCode,
      });
    } catch (e: any) {
      if (isReviewPhone && e?.response?.status === 401) {
        setError('Неверный пароль');
      } else {
        setError(extractApiError(e, 'Не получилось. Проверьте интернет и попробуйте ещё раз.'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreenLayout>
      <View key="hero" style={styles.hero}>
        <Text style={styles.title}>{isNewUser ? 'Давайте знакомиться' : 'Ваш номер телефона'}</Text>
        <Text style={styles.subtitle}>
          {isNewUser
            ? 'Этот номер у нас впервые. Как к вам обращаться?'
            : 'Подтвердим его в Telegram — без паролей и СМС.'}
        </Text>
      </View>

      <View key="phone">
        <TextInput
          // Named so the screenshot workflow can drive this form on a simulator.
          testID="login-phone"
          style={[styles.input, focusedField === 'phone' && styles.inputFocused]}
          placeholder="+7 700 000 00 00"
          placeholderTextColor={colors.textTertiary}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          returnKeyType={isNewUser ? 'next' : 'done'}
          value={phone}
          onChangeText={onPhoneChange}
          onSubmitEditing={isNewUser ? () => nameInputRef.current?.focus() : handleContinue}
          onFocus={() => setFocusedField('phone')}
          onBlur={() => setFocusedField((current) => (current === 'phone' ? null : current))}
          accessibilityLabel="Номер телефона"
        />
      </View>

      {isReviewPhone ? (
        <View key="password">
          <TextInput
            testID="login-password"
            style={[styles.input, focusedField === 'password' && styles.inputFocused]}
            placeholder="Пароль демо-аккаунта"
            placeholderTextColor={colors.textTertiary}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="done"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={handleContinue}
            onFocus={() => setFocusedField('password')}
            onBlur={() => setFocusedField((current) => (current === 'password' ? null : current))}
          />
        </View>
      ) : null}

      {isNewUser ? (
        <View key="name">
          <TextInput
            ref={nameInputRef}
            style={[styles.input, focusedField === 'name' && styles.inputFocused]}
            placeholder="Имя"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            returnKeyType="done"
            value={fullName}
            onChangeText={setFullName}
            onSubmitEditing={handleContinue}
            onFocus={() => setFocusedField('name')}
            onBlur={() => setFocusedField((current) => (current === 'name' ? null : current))}
            accessibilityLabel="Ваше имя"
          />
          <Text style={styles.roleTitle}>Вы пользуетесь приложением как</Text>
          <View style={styles.roleRow} accessibilityRole="radiogroup">
            {ROLES.map((item) => {
              const selected = role === item.value;
              return (
                <TouchableOpacity
                  key={item.value}
                  style={[styles.roleChip, selected && styles.roleChipActive]}
                  onPress={() => setRole(item.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.roleText, selected && styles.roleTextActive]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {role === 'DRIVER' ? (
            <Text style={styles.helper}>
              Такси, доставка и межгород включаются потом в профиле водителя.
            </Text>
          ) : null}
        </View>
      ) : null}

      <View key="submit">
        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <TouchableOpacity
          testID="login-submit"
          style={[styles.button, (!canSubmit || loading) && styles.buttonDisabled]}
          onPress={handleContinue}
          disabled={loading || !canSubmit}
          accessibilityRole="button"
          accessibilityState={{ disabled: loading || !canSubmit, busy: loading }}
        >
          <Text style={styles.buttonText}>{loading ? 'Подождите…' : 'Продолжить'}</Text>
        </TouchableOpacity>
        {!isReviewPhone ? (
          <Text style={styles.footnote}>
            Нужен Telegram на этом же номере. Если его нет — установите, это бесплатно.
          </Text>
        ) : null}
      </View>
    </AuthScreenLayout>
  );
};

const styles = StyleSheet.create({
  hero: {
    marginBottom: 28,
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 10,
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 16,
    lineHeight: 23,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 18,
    minHeight: 58,
    marginBottom: 14,
    color: colors.text,
    fontSize: 20,
    fontWeight: '600',
  },
  inputFocused: {
    borderColor: colors.info,
  },
  roleTitle: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 10,
  },
  roleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  roleChip: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 6,
  },
  roleChipActive: {
    backgroundColor: colors.surfaceInverse,
    borderColor: colors.surfaceInverse,
  },
  roleText: {
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  roleTextActive: {
    color: colors.textInverse,
  },
  helper: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  error: {
    color: colors.dangerTextStrong,
    marginBottom: 14,
    fontSize: 15,
    lineHeight: 21,
  },
  button: {
    backgroundColor: colors.surfaceInverse,
    borderRadius: 18,
    minHeight: 58,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonText: {
    color: colors.textInverse,
    fontSize: 18,
    fontWeight: '800',
  },
  footnote: {
    color: colors.textTertiary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 18,
  },
});
