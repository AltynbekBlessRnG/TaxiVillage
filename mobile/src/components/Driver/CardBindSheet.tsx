import React, { useEffect, useRef, useState } from 'react';
import { Text } from '../../theme/Typography';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiClient } from '../../api/client';
import { TouchableOpacity } from '../Touchable';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

export type CardBindResult = {
  state: 'BOUND' | 'FAILED' | 'PENDING' | 'NOT_STARTED';
  card: { last4: string | null; brand: string | null } | null;
  reason?: string | null;
};

/**
 * ForteBank's own card page in a web view. The driver types the card once;
 * the bank keeps it and gives us only a token, so the number never reaches
 * Zhetysu Go. When the page returns, the server asks the bank how it went.
 */
export const CardBindSheet: React.FC<{ visible: boolean; onDone: (result: CardBindResult | null) => void }> = ({
  visible,
  onDone,
}) => {
  const insets = useSafeAreaInsets();
  const [url, setUrl] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const finished = useRef(false);
  // The parent passes a new function on every render; the page must open once.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!visible) {
      setUrl(null);
      return;
    }
    finished.current = false;
    let cancelled = false;
    apiClient
      .post<{ url: string }>('/drivers/payout-card/bind')
      .then(({ data }) => {
        if (!cancelled) setUrl(data.url);
      })
      .catch(() => {
        if (!cancelled) onDoneRef.current({ state: 'FAILED', card: null, reason: t('Не удалось открыть страницу банка') });
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const finish = async () => {
    if (finished.current) return;
    finished.current = true;
    setChecking(true);
    try {
      const { data } = await apiClient.post<CardBindResult>('/drivers/payout-card/bind/finish');
      onDoneRef.current(data);
    } catch {
      onDoneRef.current(null);
    } finally {
      setChecking(false);
    }
  };

  const onNavigation = (event: WebViewNavigation) => {
    if (event.url.includes('/payouts/forte/return')) {
      finish().catch(() => null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => { finish().catch(() => undefined); }}>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('Карта для выплат')}</Text>
          <TouchableOpacity
            style={styles.close}
            onPress={() => finish().catch(() => null)}
            accessibilityRole="button"
            accessibilityLabel={t('Закрыть')}
          >
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>
        <Text style={styles.note}>
          {t('Карта вводится на защищённой странице ForteBank. Zhetysu Go не видит её номер. Банк может временно заблокировать до 30 ₸ и сразу вернуть.')}
        </Text>
        {url && !checking ? (
          <WebView
            source={{ uri: url }}
            style={styles.web}
            onNavigationStateChange={onNavigation}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.center}>
                <ActivityIndicator color={colors.accent} />
              </View>
            )}
            javaScriptEnabled
            domStorageEnabled
            setSupportMultipleWindows={false}
          />
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
            {checking ? <Text style={styles.note}>{t('Проверяем карту…')}</Text> : null}
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = themed(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingVertical: 12,
    },
    title: { color: colors.text, fontSize: 20, fontWeight: '800' },
    close: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
    },
    note: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, paddingHorizontal: 20, paddingBottom: 10 },
    web: { flex: 1, backgroundColor: colors.white },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  }),
);
