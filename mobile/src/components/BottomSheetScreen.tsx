import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../theme/Typography';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useIsFocused } from '@react-navigation/native';
import { TouchableOpacity } from './Touchable';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { colors, themed } from '../theme/colors';
import { t } from '../i18n';

type SheetContextValue = {
  /** The content's scroll offset: the sheet only follows a pull once this is 0. */
  scrollY: SharedValue<number>;
  /** Goes on the content's scroll view, which waits for the sheet's drag to decline. */
  scrollGesture: ReturnType<typeof Gesture.Native>;
  /** Where the content starts, from the top of the screen; keyboard maths needs it. */
  contentTop: number;
};

const SheetContext = createContext<SheetContextValue | null>(null);

/** Non-null when the caller is drawn inside a BottomSheetScreen. */
export const useSheet = () => useContext(SheetContext);

type Props = {
  visible: boolean;
  title: string;
  /** Swipe down, Back, the dimmed map and the cross all call this. */
  onClose: () => void;
  /** The cross; defaults to onClose. A step deep in a service closes it all. */
  onCloseAll?: () => void;
  /** Draws a back arrow before the title: the sheet is a step inside a service. */
  onBack?: () => void;
  /** Called once the sheet has slid fully out after `visible` went false. */
  onHidden?: () => void;
  children: React.ReactNode;
};

// The owner asked for the sheets "чуть выше": the map shows only as a strip.
const HEIGHT_SHARE = 0.94;

/**
 * A service opened over the map instead of as a window of its own: it grows
 * from the bottom to 90% of the screen, the map stays visible above it, and a
 * swipe down, a tap on the dimmed map or Back puts it away.
 *
 * Hand-built: the navigator here is native-stack v6, whose form sheets take no
 * detents on Android. The drag is decided on the UI thread — a responder
 * claimed from JS loses the race to a scroll view that has anything to scroll.
 */
export const BottomSheetScreen: React.FC<Props> = ({
  visible,
  title,
  onClose,
  onCloseAll,
  onBack,
  onHidden,
  children,
}) => {
  const { height } = useWindowDimensions();
  const sheetHeight = Math.round(height * HEIGHT_SHARE);
  const reduceMotion = useReduceMotion();
  const isFocused = useIsFocused();
  const [mounted, setMounted] = useState(visible);
  const [headerHeight, setHeaderHeight] = useState(0);
  const translateY = useSharedValue(sheetHeight);
  const scrollY = useSharedValue(0);
  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);
  // Set while the sheet slides out. A drag ending at the same moment (a tap on
  // the cross starts and fails the header drag) must not pull the sheet back,
  // or the slide-out never finishes and every later tap is ignored.
  const closing = useSharedValue(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onHiddenRef = useRef(onHidden);
  onHiddenRef.current = onHidden;
  const finishHide = useRef(() => {
    setMounted(false);
    onHiddenRef.current?.();
  }).current;
  const requestClose = useRef(() => onCloseRef.current()).current;

  useEffect(() => {
    if (visible) {
      closing.value = false;
      scrollY.value = 0;
      translateY.value = sheetHeight;
      setMounted(true);
      translateY.value = withTiming(0, {
        duration: reduceMotion ? 0 : 380,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }
    closing.value = true;
    translateY.value = withTiming(
      sheetHeight,
      { duration: reduceMotion ? 0 : 240, easing: Easing.in(Easing.quad) },
      (finished) => {
        if (finished) {
          runOnJS(finishHide)();
        }
      },
    );
    // Only `visible` drives the slide; a rotation mid-flight is not worth a restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Back belongs to the sheet only while its screen is on top: with a
  // restaurant pushed over the map, Back must leave the restaurant.
  useEffect(() => {
    if (!visible || !isFocused) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => subscription.remove();
  }, [visible, isFocused]);

  const { headerGesture, contentGesture, scrollGesture } = useMemo(() => {
    const follow = (translationY: number) => {
      'worklet';
      if (closing.value) {
        return;
      }
      translateY.value = Math.max(0, translationY);
    };
    const settle = (velocityY: number) => {
      'worklet';
      if (closing.value) {
        return;
      }
      if (translateY.value > sheetHeight * 0.22 || velocityY > 900) {
        runOnJS(requestClose)();
        return;
      }
      translateY.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    };

    const header = Gesture.Pan()
      .activeOffsetY(6)
      .failOffsetX([-24, 24])
      .onUpdate((event) => follow(event.translationY))
      .onEnd((event) => settle(event.velocityY))
      .onFinalize((_event, success) => {
        if (!success) {
          settle(0);
        }
      });

    // Over the content the sheet takes a drag only when the list is at its top
    // and the finger goes down; anything else is declined at once and the
    // scroll view, which waits on this gesture, scrolls as usual.
    const content = Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((event) => {
        touchStartX.value = event.allTouches[0].absoluteX;
        touchStartY.value = event.allTouches[0].absoluteY;
      })
      .onTouchesMove((event, state) => {
        const dx = event.allTouches[0].absoluteX - touchStartX.value;
        const dy = event.allTouches[0].absoluteY - touchStartY.value;
        if (scrollY.value > 0 || dy < -4 || (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy))) {
          state.fail();
        } else if (dy > 8) {
          state.activate();
        }
      })
      .onUpdate((event) => follow(event.translationY))
      .onEnd((event) => settle(event.velocityY))
      .onFinalize((_event, success) => {
        if (!success && translateY.value > 0 && translateY.value < sheetHeight) {
          settle(0);
        }
      });

    return {
      headerGesture: header,
      contentGesture: content,
      scrollGesture: Gesture.Native().requireExternalGestureToFail(content),
    };
  }, [closing, requestClose, scrollY, sheetHeight, touchStartX, touchStartY, translateY]);

  const context = useMemo<SheetContextValue>(
    () => ({ scrollY, scrollGesture, contentTop: height - sheetHeight + headerHeight }),
    [scrollY, scrollGesture, height, sheetHeight, headerHeight],
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.value, [0, sheetHeight], [1, 0], 'clamp'),
  }));

  if (!mounted) {
    return null;
  }

  return (
    <View style={styles.root} pointerEvents="box-none">
      <Animated.View style={[styles.backdrop, backdropStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("Закрыть: {0}", [title])}
        />
      </Animated.View>
      <Animated.View style={[styles.sheet, { height: sheetHeight }, sheetStyle]} accessibilityViewIsModal>
        <GestureDetector gesture={headerGesture}>
          <View style={styles.header} onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
            <View style={styles.grabber} />
            <View style={styles.titleRow}>
              {onBack ? (
                <TouchableOpacity
                  style={styles.roundButton}
                  onPress={onBack}
                  accessibilityRole="button"
                  accessibilityLabel={t("Назад")}
                >
                  <Ionicons name="chevron-back" size={22} color={colors.text} />
                </TouchableOpacity>
              ) : null}
              <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
                {title}
              </Text>
              <TouchableOpacity
                style={styles.roundButton}
                onPress={onCloseAll ?? onClose}
                accessibilityRole="button"
                accessibilityLabel={t("Закрыть")}
              >
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
          </View>
        </GestureDetector>
        <GestureDetector gesture={contentGesture}>
          <View style={styles.body}>
            <SheetContext.Provider value={context}>{children}</SheetContext.Provider>
          </View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    zIndex: 50,
    elevation: 50,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderTopWidth: 1,
    borderColor: colors.sheetEdge,
    overflow: 'hidden',
  },
  header: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.sheetGrabber,
    marginTop: 2,
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    flex: 1,
    color: colors.text,
    fontSize: 25,
    lineHeight: 32,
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
  body: {
    flex: 1,
  },
}));
