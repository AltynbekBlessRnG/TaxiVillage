import React, { forwardRef, useCallback } from 'react';
import {
  GestureResponderEvent,
  LayoutChangeEvent,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  ViewStyle,
  type HostInstance,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type TouchableOpacityProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** Opacity while held. 1 turns the press feedback off entirely. */
  activeOpacity?: number;
};

// A press sinks in quickly and settles back without overshoot: a slow fade-in reads as lag,
// and a bounce on every tap of an everyday app gets tiring fast.
const PRESS_IN = { duration: 90 };
const RELEASE = { damping: 22, stiffness: 340, mass: 0.6 };

/**
 * Drop-in replacement for React Native's TouchableOpacity. The stock one
 * flashes to 20% opacity and snaps back, which is most of what made taps feel
 * jerky; this one dims gently and shrinks the element a few points.
 */
export const TouchableOpacity = forwardRef<HostInstance, TouchableOpacityProps>(function TouchableOpacity(
  { style, activeOpacity = 0.85, onPressIn, onPressOut, onLayout, ...rest },
  ref,
) {
  const reduceMotion = useReducedMotion();
  const pressed = useSharedValue(0);
  // Shrink by a few points, not a percentage: 4% of a full-width card is a
  // lurch, 4% of a round icon button is barely visible.
  const shrink = useSharedValue(0.04);

  const flat = StyleSheet.flatten(style) || {};
  const baseOpacity = typeof flat.opacity === 'number' ? flat.opacity : 1;
  const ownsTransform = flat.transform != null;
  const still = activeOpacity >= 1;

  const animatedStyle = useAnimatedStyle(() => {
    if (still) {
      return {};
    }
    const opacity = baseOpacity * (1 - (1 - activeOpacity) * pressed.value);
    if (ownsTransform || reduceMotion) {
      return { opacity };
    }
    return { opacity, transform: [{ scale: 1 - shrink.value * pressed.value }] };
  });

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      pressed.value = withTiming(1, PRESS_IN);
      onPressIn?.(event);
    },
    [onPressIn, pressed],
  );

  const handlePressOut = useCallback(
    (event: GestureResponderEvent) => {
      pressed.value = withSpring(0, RELEASE);
      onPressOut?.(event);
    },
    [onPressOut, pressed],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      const size = Math.max(width, height, 1);
      shrink.value = Math.min(0.05, 10 / size);
      onLayout?.(event);
    },
    [onLayout, shrink],
  );

  return (
    <AnimatedPressable
      ref={ref}
      {...rest}
      style={[style, animatedStyle]}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onLayout={handleLayout}
    />
  );
});
