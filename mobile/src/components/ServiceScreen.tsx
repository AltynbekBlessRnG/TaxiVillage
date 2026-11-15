import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TouchableOpacity } from './Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSheet } from './BottomSheetScreen';

type ServiceScreenProps = {
  accentColor: string;
  /** Kept for callers; no longer drawn — the title and back link already say where you are. */
  eyebrow?: string;
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  children: React.ReactNode;
  /** Pinned under the scroll, always in reach: a cart, a submit. */
  footer?: React.ReactNode;
};

export const ServiceScreen: React.FC<ServiceScreenProps> = ({
  accentColor: _accentColor,
  eyebrow: _eyebrow,
  title,
  subtitle,
  backLabel = 'Назад',
  onBack,
  children,
  footer,
}) => {
  // Inside a bottom sheet the sheet draws the title and takes the top edge,
  // and a pull down at the top of the content puts the sheet away.
  const sheet = useSheet();
  const ownScrollY = useSharedValue(0);
  const sheetScrollY = sheet?.scrollY ?? ownScrollY;
  const reportScroll = useAnimatedScrollHandler((event) => {
    sheetScrollY.value = event.contentOffset.y;
  });
  const Scroll = sheet ? Animated.ScrollView : ScrollView;
  const scroll = (
      <Scroll
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        // No rubber band inside a sheet: the pull at the top belongs to the sheet.
        overScrollMode={sheet ? 'never' : undefined}
        bounces={!sheet}
        scrollEventThrottle={sheet ? 16 : undefined}
        onScroll={sheet ? reportScroll : undefined}
      >
        {sheet ? null : (
        <View style={styles.header}>
          {onBack ? (
            <TouchableOpacity style={styles.backButton} onPress={onBack}>
              <Text style={styles.backText}>← {backLabel}</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          <View style={styles.headerDivider} />
        </View>
        )}
        {children}
      </Scroll>
  );
  return (
  <SafeAreaView
    style={styles.container}
    edges={sheet ? ['right', 'bottom', 'left'] : ['top', 'right', 'bottom', 'left']}
  >
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
    >
      {sheet ? <GestureDetector gesture={sheet.scrollGesture}>{scroll}</GestureDetector> : scroll}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </KeyboardAvoidingView>
  </SafeAreaView>
  );
};

export const ServiceCard: React.FC<{ children: React.ReactNode; compact?: boolean }> = ({
  children,
  compact = false,
}) => <View style={[styles.card, compact && styles.compactCard]}>{children}</View>;

export const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Text style={styles.sectionTitle}>{children}</Text>
);

export const PrimaryButton: React.FC<{
  title: string;
  onPress: () => void;
  accentColor?: string;
  disabled?: boolean;
}> = ({ title, onPress, accentColor = colors.text, disabled = false }) => (
  <TouchableOpacity
    style={[
      styles.primaryButton,
      { backgroundColor: accentColor },
      disabled && { opacity: 0.55 },
    ]}
    onPress={onPress}
    activeOpacity={0.9}
    disabled={disabled}
  >
    <Text style={styles.primaryButtonText}>{title}</Text>
  </TouchableOpacity>
);

export const SecondaryButton: React.FC<{
  title: string;
  onPress: () => void;
}> = ({ title, onPress }) => (
  <TouchableOpacity style={styles.secondaryButton} onPress={onPress} activeOpacity={0.9}>
    <Text style={styles.secondaryButtonText}>{title}</Text>
  </TouchableOpacity>
);

export const InlineLabel: React.FC<{ label: string; value: string; accentColor?: string }> = ({
  label,
  value,
  accentColor = colors.text,
}) => (
  <View style={styles.inlineLabel}>
    <Text style={styles.inlineLabelText}>{label}</Text>
    <Text style={[styles.inlineValueText, { color: accentColor }]} numberOfLines={2}>
      {value}
    </Text>
  </View>
);

export const ChipRow: React.FC<{ items: string[] }> = ({ items }) => (
  <View style={styles.chipRow}>
    {items.map((item) => (
      <View key={item} style={styles.chip}>
        <Text style={styles.chipText}>{item}</Text>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 8,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 96,
  },
  header: {
    marginBottom: 20,
  },
  backButton: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 18,
  },
  backText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  title: {
    color: colors.text,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '900',
    marginBottom: 10,
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
  },
  headerDivider: {
    height: 1,
    backgroundColor: colors.surface,
    marginTop: 18,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    marginBottom: 16,
  },
  compactCard: {
    padding: 16,
    borderRadius: 22,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
    letterSpacing: 0.2,
  },
  primaryButton: {
    borderRadius: 20,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  primaryButtonText: {
    color: colors.textInverse,
    fontSize: 17,
    fontWeight: '900',
  },
  secondaryButton: {
    borderRadius: 18,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
  },
  secondaryButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  inlineLabel: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 16,
  },
  inlineLabelText: {
    color: colors.textSecondary,
    fontSize: 14,
    flex: 1,
  },
  inlineValueText: {
    fontSize: 15,
    fontWeight: '800',
    flex: 1,
    textAlign: 'right',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
  },
  chipText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
});
