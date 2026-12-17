import React, { useState } from 'react';
import { Text } from '../theme/Typography';
import { Pressable, StyleSheet, View } from 'react-native';
import { checkServerNow, useServerDown } from '../api/serverStatus';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, themed } from '../theme/colors';
import { t } from '../i18n';

interface Props {
  visible: boolean;
}

/**
 * A strip across the top of the map screens. It ignores touches so the burger
 * menu and the driver's online switch underneath stay usable while it shows.
 */
export const ConnectionBanner: React.FC<Props> = ({ visible }) => {
  const insets = useSafeAreaInsets();
  const serverDown = useServerDown();

  // When the server itself is down the app-wide banner already says so.
  if (!visible || serverDown) {
    return null;
  }

  return (
    <View
      style={[styles.banner, { paddingTop: Math.max(insets.top, 12) + 6 }]}
      pointerEvents="none"
    >
      <Text style={styles.text}>{t("Нет соединения. Ждём сеть...")}</Text>
    </View>
  );
};

/**
 * App-wide: shown on every screen, the login screen included, while the
 * server gives no answer. Without it, buttons looked dead — a store reviewer
 * rejected the app for exactly that. Tap to check again; it also checks by
 * itself and disappears as soon as the server answers.
 */
export const ServerDownBanner: React.FC = () => {
  const insets = useSafeAreaInsets();
  const serverDown = useServerDown();
  const [checking, setChecking] = useState(false);

  if (!serverDown) {
    return null;
  }

  const retry = async () => {
    if (checking) return;
    setChecking(true);
    await checkServerNow();
    setChecking(false);
  };

  return (
    <Pressable
      onPress={retry}
      accessibilityRole="button"
      accessibilityLabel={t("Нет связи с сервером. Нажмите, чтобы проверить ещё раз.")}
      style={[styles.banner, { paddingTop: Math.max(insets.top, 12) + 6 }]}
    >
      <Text style={styles.text}>
        {checking ? t("Проверяем связь…") : t("Нет связи с сервером. Нажмите, чтобы проверить ещё раз.")}
      </Text>
    </Pressable>
  );
};

const styles = themed(() => StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 8,
    // A solid fill and white text read the same in the light and dark
    // themes; the old translucent dark red with red text vanished in light.
    backgroundColor: colors.dangerStrong,
    zIndex: 200,
  },
  text: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
}));
