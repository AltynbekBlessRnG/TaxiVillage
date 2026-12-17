import React, { useEffect, useRef, useState } from 'react';
import { Text } from '../../theme/Typography';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiClient } from '../../api/client';
import { BASE_URL } from '../../api/instance';
import { loadAuth } from '../../storage/authStorage';
import { TouchableOpacity } from '../Touchable';
import { colors, themed } from '../../theme/colors';
import { t } from '../../i18n';

export type HalykPayoutResult = {
  state: 'PAID' | 'FAILED' | 'PENDING' | 'NOT_STARTED';
  amount: number;
  cardMask: string | null;
  reason: string | null;
};

type Props = {
  visible: boolean;
  /**
   * Called once with what Halyk says, after the page closes either way.
   * declined: Halyk's page itself ended on its failure link.
   */
  onDone: (result: HalykPayoutResult | null, declined: boolean) => void;
};

/**
 * Halyk's own payout page in a web view. The driver types the card there,
 * so the app and our server never see the card number. When Halyk sends the
 * page back to our return link, or the driver closes it, we ask the server,
 * which asks Halyk, how it went.
 */
export const HalykPayoutSheet: React.FC<Props> = ({ visible, onDone }) => {
  const insets = useSafeAreaInsets();
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  const [checking, setChecking] = useState(false);
  const finished = useRef(false);

  useEffect(() => {
    if (!visible) {
      setSource(null);
      return;
    }
    finished.current = false;
    let cancelled = false;
    (async () => {
      // Any authorised call first, so an expired token is refreshed before
      // the web view sends it; the page cannot refresh it itself.
      await apiClient.post('/drivers/promo-payouts/halyk/check').catch(() => null);
      const auth = await loadAuth();
      if (!cancelled && auth?.accessToken) {
        setSource({
          uri: `${BASE_URL}/drivers/promo-payouts/halyk/page`,
          headers: { Authorization: `Bearer ${auth.accessToken}` },
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const finish = async (declined = false) => {
    if (finished.current) return;
    finished.current = true;
    setChecking(true);
    try {
      const { data } = await apiClient.post<HalykPayoutResult>('/drivers/promo-payouts/halyk/check');
      onDone(data, declined);
    } catch {
      onDone(null, declined);
    } finally {
      setChecking(false);
    }
  };

  const onNavigation = (event: WebViewNavigation) => {
    if (event.url.includes('/payouts/halyk/return')) {
      finish(event.url.includes('result=fail')).catch(() => null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => { finish().catch(() => undefined); }}>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{t("Вывод на карту")}</Text>
          <TouchableOpacity
            style={styles.close}
            onPress={() => finish().catch(() => null)}
            accessibilityRole="button"
            accessibilityLabel={t("Закрыть")}
          >
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>
        <Text style={styles.note}>
          {t("Номер карты вводится на защищённой странице Halyk Bank. Zhetysu Go его не видит.")}</Text>
        {source && !checking ? (
          <WebView
            source={source}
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
            {checking ? <Text style={styles.note}>{t("Проверяем выплату…")}</Text> : null}
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = themed(() => StyleSheet.create({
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
}));
