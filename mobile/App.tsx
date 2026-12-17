import 'react-native-gesture-handler';
import React from 'react';
import {
  DarkTheme,
  DefaultTheme,
  LinkingOptions,
  NavigationContainer,
  type NavigationState,
  Theme,
} from '@react-navigation/native';
import { loadAsync } from 'expo-font';
import { fonts } from './src/theme/Typography';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { AlertHost } from './src/components/AppAlert';
import { ServerDownBanner } from './src/components/ConnectionBanner';
import { AppNavigator } from './src/navigation/AppNavigator';
import { RootStackParamList } from './src/navigation/AppNavigator';
import { navigationRef } from './src/navigation/rootNavigation';
import { initializeNotifications } from './src/utils/notifications';
import './src/location/backgroundTracking';
import { colors } from './src/theme/colors';
import { loadThemePreference, useColorScheme } from './src/theme/themePreference';
import { loadLanguage, useLanguage } from './src/i18n';

// Without a theme the container falls back to DefaultTheme, whose background is
// rgb(242, 242, 242) — and that near-white shows through for a frame on every
// push and pop, which is the flicker between screens.
// Keep the native splash up until the first real screen is mounted, then fade
// it out. Hiding it on its own left a blank frame, then a spinner, then the
// screen - three jumps before anyone could tap anything.
SplashScreen.preventAutoHideAsync().catch(() => null);
SplashScreen.setOptions({ duration: 350, fade: true });

const hideSplash = () => {
  SplashScreen.hideAsync().catch(() => null);
};

const navigationTheme = (scheme: 'light' | 'dark'): Theme => {
  const base = scheme === 'light' ? DefaultTheme : DarkTheme;
  return {
    ...base,
    dark: scheme === 'dark',
    colors: { ...base.colors, primary: colors.accent, background: colors.bg, card: colors.bg, text: colors.text, border: colors.border },
  };
};

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['zhetysu://'],
  config: {
    screens: {
      FoodOrderStatus: 'food-order/:orderId',
      FoodOrderHistory: 'food-orders',
      FoodDeliveries: 'driver/food-deliveries',
      MerchantOrders: 'merchant-orders/:orderId',
    },
  },
};

export default function App() {
  const scheme = useColorScheme();
  const language = useLanguage();
  // Theme or language: either change rebuilds every screen in place.
  const look = `${scheme}-${language}`;
  const [themeReady, setThemeReady] = React.useState(false);
  // A theme switch remounts the screens so every style is rebuilt in the new
  // colours; the navigation state is carried over, so nobody loses their place.
  const savedState = React.useRef<NavigationState | undefined>(undefined);
  const [mountKey, setMountKey] = React.useState(look);
  if (mountKey !== look) {
    savedState.current = navigationRef.isReady() ? (navigationRef.getRootState() as NavigationState) : undefined;
    setMountKey(look);
  }

  React.useEffect(() => {
    Promise.all([loadThemePreference(), loadLanguage(), loadAsync(fonts).catch(() => null)]).finally(() => setThemeReady(true));
  }, []);

  React.useEffect(() => {
    initializeNotifications().catch(() => null);
    // A stuck auth read must never leave someone staring at the logo.
    const fallback = setTimeout(hideSplash, 5000);
    return () => clearTimeout(fallback);
  }, []);

  // The splash stays up while the saved theme loads; nothing flashes.
  if (!themeReady) {
    return null;
  }

  return (
    <GestureHandlerRootView key={mountKey} style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      <SafeAreaProvider>
        <NavigationContainer
          ref={navigationRef}
          linking={linking}
          initialState={savedState.current}
          theme={navigationTheme(scheme)}
          onReady={hideSplash}
        >
          <AppNavigator />
        </NavigationContainer>
        <ServerDownBanner />
        <AlertHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
