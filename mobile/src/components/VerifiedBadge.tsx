import React from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, themed } from '../theme/colors';
import { t } from '../i18n';

/**
 * "Документы проверены": an admin approved the driver's license and car
 * registration. Renders nothing for an unchecked driver, so
 * callers can pass the flag straight through.
 */
export const VerifiedBadge: React.FC<{ verified?: boolean | null }> = ({ verified }) => {
  if (!verified) {
    return null;
  }
  return (
    <View style={styles.badge} accessibilityRole="text" accessibilityLabel={t("Документы водителя проверены")}>
      <Ionicons name="shield-checkmark" size={13} color={colors.successText} />
      <Text style={styles.text}>{t("Документы проверены")}</Text>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 4,
  },
  text: {
    color: colors.successText,
    fontSize: 11,
    fontWeight: '800',
  },
}));
