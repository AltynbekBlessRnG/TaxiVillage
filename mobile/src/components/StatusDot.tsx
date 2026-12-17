import React from 'react';
import { Text } from '../theme/Typography';
import { StyleSheet, View } from 'react-native';
import { colors, themed } from '../theme/colors';

/**
 * A state said in words, with a small coloured dot in front: «● Открыто».
 * Replaces the tinted capsules, which read as generated UI rather than as
 * a fact about the place.
 */
export const StatusDot: React.FC<{ label: string; tone: 'ok' | 'off' | 'wait' | 'neutral' }> = ({
  label,
  tone,
}) => (
  <View style={styles.row}>
    <View style={[styles.dot, { backgroundColor: DOT[tone] }]} />
    <Text style={styles.text}>{label}</Text>
  </View>
);

const DOT = themed(() => ({
  ok: colors.success,
  off: colors.danger,
  wait: colors.warning,
  neutral: colors.textTertiary,
} as const));

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
}));
