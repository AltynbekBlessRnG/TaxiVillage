import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, FadeIn } from 'react-native-reanimated';

/**
 * Wraps a screen's loaded content so it fades in over the loading state
 * instead of replacing the spinner in a single frame.
 */
export const FadeInScreen: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Animated.View
    style={styles.fill}
    entering={FadeIn.duration(280).easing(Easing.out(Easing.quad))}
  >
    {children}
  </Animated.View>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
