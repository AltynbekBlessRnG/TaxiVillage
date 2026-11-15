import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';

/** "Айбек Сериков" → "АС"; a phone number or nothing → a person icon. */
export const initialsOf = (name?: string | null) => {
  const letters = String(name || '')
    .split(/\s+/)
    .filter((part) => /^\p{L}/u.test(part))
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
  return letters || null;
};

export const Avatar: React.FC<{ name?: string | null; size?: number }> = ({ name, size = 44 }) => {
  const initials = initialsOf(name);
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {initials ? (
        <Text style={styles.avatarText}>{initials}</Text>
      ) : (
        <Ionicons name="person" size={size * 0.45} color={colors.sheetTextSecondary} />
      )}
    </View>
  );
};

/** Free seats lit, taken seats dim: how full the car is, without reading. */
export const SeatIcons: React.FC<{ free: number; total: number; size?: number }> = ({
  free,
  total,
  size = 20,
}) => {
  const count = Math.min(Math.max(total, free, 0), 8);
  return (
    <View style={styles.seats} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, index) => (
        <MaterialCommunityIcons
          key={index}
          name="car-seat"
          size={size}
          color={index < free ? colors.accent : colors.sheetGrabber}
        />
      ))}
    </View>
  );
};

/** Blue dot, line, red square: the same marks as the route on the map. */
export const RouteLine: React.FC<{ from: string; to: string; fromNote?: string; toNote?: string }> = ({
  from,
  to,
  fromNote,
  toNote,
}) => (
  <View accessibilityLabel={`${from} — ${to}${fromNote ? `, ${fromNote}` : ''}`}>
    <View style={styles.routeEnd}>
      <View style={styles.routeDot} />
      <Text style={styles.routeCity} numberOfLines={1}>{from}</Text>
      {fromNote ? <Text style={styles.routeNote}>{fromNote}</Text> : null}
    </View>
    <View style={styles.routeStem} />
    <View style={styles.routeEnd}>
      <View style={styles.routeSquare} />
      <Text style={styles.routeCity} numberOfLines={1}>{to}</Text>
      {toNote ? <Text style={styles.routeNote}>{toNote}</Text> : null}
    </View>
  </View>
);

export type ProgressStep = { icon: keyof typeof Ionicons.glyphMap; label: string };

/** Round icons joined by a line; everything up to `current` is lit. */
export const StepProgress: React.FC<{ steps: ProgressStep[]; current: number; color?: string }> = ({
  steps,
  current,
  color = colors.accent,
}) => (
  <View
    style={styles.progress}
    accessibilityRole="progressbar"
    accessibilityLabel={steps[current] ? `Сейчас: ${steps[current].label}` : undefined}
  >
    {steps.map((step, index) => {
      const done = index <= current;
      return (
        // Earlier cells sit above later ones, so the joining line, drawn by
        // the later cell, passes under the earlier circle instead of over it.
        <View key={step.label} style={[styles.progressCell, { zIndex: steps.length - index }]}>
          {index > 0 ? (
            <View style={[styles.progressLine, { backgroundColor: done ? color : colors.sheetEdge }]} />
          ) : null}
          <View style={[styles.progressDot, { backgroundColor: done ? color : colors.sheetRaised }]}>
            <Ionicons name={step.icon} size={20} color={done ? colors.textInverse : colors.sheetTextSecondary} />
          </View>
          <Text
            style={[
              styles.progressLabel,
              done && styles.progressLabelDone,
              index === current && styles.progressLabelCurrent,
            ]}
            numberOfLines={1}
          >
            {step.label}
          </Text>
        </View>
      );
    })}
  </View>
);

/** One round icon button on a sheet: call, message, locate. */
export const RoundIcon: React.FC<{ name: keyof typeof Ionicons.glyphMap; accent?: boolean }> = ({
  name,
  accent = false,
}) => (
  <View style={[styles.round, accent && styles.roundAccent]}>
    <Ionicons name={name} size={20} color={accent ? colors.onAccent : colors.text} />
  </View>
);

const styles = StyleSheet.create({
  avatar: {
    backgroundColor: colors.sheetRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '800',
  },
  seats: {
    flexDirection: 'row',
    gap: 2,
  },
  routeEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  routeDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.info },
  routeSquare: { width: 10, height: 10, backgroundColor: colors.danger },
  routeStem: {
    width: 2,
    height: 16,
    marginVertical: 3,
    marginLeft: 4,
    backgroundColor: colors.sheetGrabber,
  },
  routeCity: {
    flex: 1,
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
  },
  routeNote: {
    color: colors.sheetTextSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  progress: {
    flexDirection: 'row',
    paddingVertical: 4,
  },
  progressCell: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
  },
  progressLine: {
    position: 'absolute',
    top: 19,
    right: '50%',
    width: '100%',
    height: 3,
  },
  progressDot: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressLabel: {
    color: colors.sheetTextSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  progressLabelDone: {
    color: colors.text,
  },
  progressLabelCurrent: {
    fontWeight: '800',
  },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sheetRaised,
  },
  roundAccent: {
    backgroundColor: colors.accent,
  },
});
