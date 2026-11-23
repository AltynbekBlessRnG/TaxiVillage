import React from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { colors, themed } from '../theme/colors';

type AuthScreenLayoutProps = {
  children: React.ReactNode;
};

export const AuthScreenLayout: React.FC<AuthScreenLayoutProps> = ({ children }) => (
  <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={Keyboard.dismiss}
      >
        {React.Children.toArray(children).map((child, index) => (
          // Each block rises in a beat after the one above it, so the screen
          // arrives as one movement instead of appearing all at once.
          <Animated.View
            key={(child as React.ReactElement).key ?? index}
            entering={FadeInDown.duration(380)
              .delay(Math.min(index, 4) * 50)
              .easing(Easing.out(Easing.cubic))
              .withInitialValues({ transform: [{ translateY: 14 }] })}
          >
            {child}
          </Animated.View>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>
);

const styles = themed(() => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.sheet,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 28,
  },
}));
