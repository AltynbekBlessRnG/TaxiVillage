import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Text } from '../theme/Typography';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { TouchableOpacity } from './Touchable';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, themed } from '../theme/colors';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { BottomSheetScreen, useSheet } from './BottomSheetScreen';
import { t } from '../i18n';

type Measurable = {
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
};

const RevealContext = createContext<(node: Measurable | null) => void>(() => undefined);

/**
 * Scrolls the screen just enough to lift something out from under the
 * keyboard, for content that appears while typing (address suggestions).
 */
export const useReveal = () => useContext(RevealContext);

type ServiceScreenProps = {
  accentColor: string;
  /** Kept for callers; no longer drawn — the title and back link already say where you are. */
  eyebrow?: string;
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  children?: React.ReactNode;
  /** A spinner in place of the content, inside the same sheet and header. */
  loading?: boolean;
  /** Pinned under the scroll, always in reach: a cart, a submit. */
  footer?: React.ReactNode;
  /**
   * Draw the screen as a sheet over whatever is behind it (the map, or the
   * service sheet it was opened from). The route must be registered as a
   * transparent modal. Swipe down and Back go back a step; the cross
   * returns to the map with every service sheet closed.
   */
  asSheet?: boolean;
  /** The screen's own scroll view, for jumping to a section. */
  scrollRef?: React.RefObject<any>;
  /** Scroll offset as it changes, for screens that follow the reader. */
  onScrollY?: (y: number) => void;
  /** Drawn at the right of the title on a full page (not a sheet). */
  headerRight?: React.ReactNode;
};

/** A pushed screen drawn as a sheet: it slides out, then the route goes. */
const RoutedSheet: React.FC<{ title: string; onBack?: () => void; children: React.ReactNode }> = ({
  title,
  onBack,
  children,
}) => {
  const navigation = useNavigation<any>();
  const [open, setOpen] = useState(true);
  const after = useRef<(() => void) | null>(null);
  const leave = useCallback((then: () => void) => {
    if (after.current) {
      return;
    }
    after.current = then;
    setOpen(false);
  }, []);
  const back = useCallback(
    () => leave(onBack ?? (() => navigation.goBack())),
    [leave, navigation, onBack],
  );
  // The cross goes all the way home: the passenger's map with its service
  // sheet closed, or the first screen of a driver or a merchant.
  const closeAll = useCallback(
    () =>
      leave(() => {
        const root = navigation.getState()?.routes?.[0]?.name;
        if (root === 'PassengerHome') {
          navigation.navigate('PassengerHome', { closeServiceSheet: true });
        } else {
          navigation.popToTop();
        }
      }),
    [leave, navigation],
  );
  return (
    <View style={styles.routedRoot} pointerEvents="box-none">
      <BottomSheetScreen
        visible={open}
        title={title}
        onClose={back}
        onBack={back}
        onCloseAll={closeAll}
        onHidden={() => after.current?.()}
      >
        {children}
      </BottomSheetScreen>
    </View>
  );
};

export const ServiceScreen: React.FC<ServiceScreenProps> = (props) => {
  const parentSheet = useSheet();
  if (props.asSheet && !parentSheet) {
    return (
      <RoutedSheet title={props.title} onBack={props.onBack}>
        <ServiceBody {...props} />
      </RoutedSheet>
    );
  }
  return <ServiceBody {...props} />;
};

const ServiceBody: React.FC<ServiceScreenProps> = ({
  accentColor: _accentColor,
  eyebrow: _eyebrow,
  title,
  subtitle,
  backLabel = t("Назад"),
  onBack,
  children,
  footer,
  asSheet: _asSheet,
  loading = false,
  scrollRef,
  onScrollY,
  headerRight,
}) => {
  // Inside a bottom sheet the sheet draws the title and takes the top edge,
  // and a pull down at the top of the content puts the sheet away.
  const sheet = useSheet();
  const ownScrollY = useSharedValue(0);
  const ownScrollRef = useRef<any>(null);
  const listRef = scrollRef ?? ownScrollRef;
  const footerHeight = useRef(0);
  const keyboardTop = useRef<number | null>(null);
  const sheetScrollY = sheet?.scrollY ?? ownScrollY;
  const reportScroll = useAnimatedScrollHandler(
    (event) => {
      sheetScrollY.value = event.contentOffset.y;
      if (onScrollY) {
        runOnJS(onScrollY)(event.contentOffset.y);
      }
    },
    [onScrollY],
  );
  const reveal = useCallback(
    (node: Measurable | null) => {
      if (!node || keyboardTop.current === null) {
        return;
      }
      const bottomEdge = keyboardTop.current - footerHeight.current - 16;
      node.measureInWindow((_x, y, _width, height) => {
        const hidden = y + height - bottomEdge;
        if (hidden <= 0) {
          return;
        }
        // Something taller than the space left keeps its top on the screen.
        const room = Math.max(0, y - ((sheet?.contentTop ?? 0) + 12));
        listRef.current?.scrollTo?.({ y: sheetScrollY.value + Math.min(hidden, room), animated: true });
      });
    },
    [listRef, sheet?.contentTop, sheetScrollY],
  );
  // The keyboard covered the field being typed into (the comment and the
  // price at the bottom of a form); once it is up, bring that field in view.
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      const field = TextInput.State.currentlyFocusedInput() as unknown as Measurable | null;
      requestAnimationFrame(() => reveal(field));
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null;
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [reveal]);
  const Scroll = sheet ? Animated.ScrollView : ScrollView;
  const scroll = (
      <Scroll
        ref={listRef}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        // No rubber band inside a sheet: the pull at the top belongs to the sheet.
        overScrollMode={sheet ? 'never' : undefined}
        bounces={!sheet}
        scrollEventThrottle={16}
        onScroll={
          sheet
            ? reportScroll
            : (event: any) => {
                ownScrollY.value = event.nativeEvent.contentOffset.y;
                onScrollY?.(event.nativeEvent.contentOffset.y);
              }
        }
      >
        {sheet || !subtitle ? null : <Text style={styles.subtitle}>{subtitle}</Text>}
        <RevealContext.Provider value={reveal}>{children}</RevealContext.Provider>
      </Scroll>
  );
  // A full page draws the same header a sheet does: round back, big title.
  const pageHeader = sheet ? null : (
    <View style={styles.pageHeader}>
      {onBack ? (
        <TouchableOpacity
          style={styles.roundButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={backLabel}
        >
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </TouchableOpacity>
      ) : null}
      <Text style={styles.pageTitle} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {headerRight}
    </View>
  );
  return (
  <SafeAreaView
    style={[styles.container, styles.sheetContainer]}
    edges={sheet ? ['right', 'bottom', 'left'] : ['top', 'right', 'bottom', 'left']}
  >
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      // It measures itself from its parent; in a sheet that starts lower down.
      keyboardVerticalOffset={(sheet?.contentTop ?? 0) + (Platform.OS === 'ios' ? 12 : 0)}
    >
      {pageHeader}
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={_accentColor} />
        </View>
      ) : sheet ? (
        <GestureDetector gesture={sheet.scrollGesture}>{scroll}</GestureDetector>
      ) : (
        scroll
      )}
      {footer && !loading ? (
        <View
          style={[styles.footer, styles.sheetFooter]}
          onLayout={(event) => {
            footerHeight.current = event.nativeEvent.layout.height;
          }}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  </SafeAreaView>
  );
};

export const ServiceCard: React.FC<{ children: React.ReactNode; compact?: boolean }> = ({
  children,
  compact = false,
}) => <View style={[styles.card, compact && styles.compactCard, styles.sheetCard]}>{children}</View>;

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
}> = ({ title, onPress }) => {
  return (
    <TouchableOpacity
      style={[styles.secondaryButton, styles.sheetCard]}
      onPress={onPress}
      activeOpacity={0.9}
    >
      <Text style={styles.secondaryButtonText}>{title}</Text>
    </TouchableOpacity>
  );
};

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

const styles = themed(() => StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routedRoot: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: colors.sheet,
  },
  sheetCard: {
    backgroundColor: colors.sheetCard,
    borderColor: colors.sheetBorder,
  },
  sheetFooter: {
    backgroundColor: colors.sheet,
    borderTopColor: colors.sheetBorder,
    paddingBottom: 14,
  },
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
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 10,
  },
  pageTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 25,
    fontWeight: '900',
  },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sheetCard,
    borderWidth: 1,
    borderColor: colors.sheetBorder,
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
    color: colors.sheetTextSecondary,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 14,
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
    color: colors.sheetTextSecondary,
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
}));
