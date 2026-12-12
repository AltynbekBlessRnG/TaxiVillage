import React, { useEffect, useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { LoginScreen } from '../screens/Auth/LoginScreen';
import { VerifyPhoneScreen } from '../screens/Auth/VerifyPhoneScreen';
import { PassengerHomeScreen } from '../screens/Passenger/PassengerHomeScreen';
import { PassengerProfileScreen } from '../screens/Passenger/PassengerProfileScreen';
import { RideDetailsScreen } from '../screens/Passenger/RideStatusScreen';
import { FavoriteAddressesScreen } from '../screens/Passenger/FavoriteAddressesScreen';
import { PassengerCashbackScreen } from '../screens/Passenger/PassengerCashbackScreen';
import { FoodHomeScreen } from '../screens/Passenger/FoodHomeScreen';
import { RestaurantScreen } from '../screens/Passenger/RestaurantScreen';
import { CartScreen } from '../screens/Passenger/CartScreen';
import { FoodCheckoutScreen } from '../screens/Passenger/FoodCheckoutScreen';
import { FoodOrderStatusScreen } from '../screens/Passenger/FoodOrderStatusScreen';
import { FoodOrderHistoryScreen } from '../screens/Passenger/FoodOrderHistoryScreen';
import { IntercityHomeScreen } from '../screens/Passenger/IntercityHomeScreen';
import { IntercityOffersScreen } from '../screens/Passenger/IntercityOffersScreen';
import { IntercityBookingScreen } from '../screens/Passenger/IntercityBookingScreen';
import { IntercityTripStatusScreen } from '../screens/Passenger/IntercityTripStatusScreen';
import { IntercityOrderStatusScreen } from '../screens/Passenger/IntercityOrderStatusScreen';
import { IntercityChatScreen } from '../screens/Passenger/IntercityChatScreen';
import { DriverHomeScreen } from '../screens/Driver/DriverHomeScreen';
import { FoodDeliveriesScreen } from '../screens/Driver/FoodDeliveriesScreen';
import { DriverProfileScreen } from '../screens/Driver/DriverProfileScreen';
import { DriverBalanceScreen } from '../screens/Driver/DriverBalanceScreen';
import { DriverDocumentsScreen } from '../screens/Driver/DriverDocumentsScreen';
import { MerchantDashboardScreen, MerchantSettingsScreen } from '../screens/Merchant/MerchantDashboardScreen';
import { MerchantOrdersScreen } from '../screens/Merchant/MerchantOrdersScreen';
import { MenuEditorScreen } from '../screens/Merchant/MenuEditorScreen';
import { IntercityTripScreen } from '../screens/IntercityDriver/IntercityTripScreen';
import { IntercityRequestsScreen } from '../screens/IntercityDriver/IntercityRequestsScreen';
import { IntercityMyTripsScreen } from '../screens/IntercityDriver/IntercityMyTripsScreen';
import { IntercityDriverOrderScreen } from '../screens/IntercityDriver/IntercityDriverOrderScreen';
import { RideHistoryScreen } from '../screens/RideHistoryScreen';
import { CargoOrderStatusScreen } from '../screens/Cargo/CargoOrderStatusScreen';
import { CargoDriverScreen } from '../screens/Cargo/CargoDriverScreen';
import { ChatScreen } from '../screens/Passenger/ChatScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { MessagesScreen } from '../screens/MessagesScreen';
import { loadAuth } from '../storage/authStorage';
import { setAuthToken } from '../api/client';
import { registerPushToken } from '../utils/notifications';
import { colors } from '../theme/colors';

import { GuideScreen, type GuideRole } from '../screens/GuideScreen';

export type RootStackParamList = {
  Login: undefined;
  VerifyPhone: {
    flow: 'LOGIN' | 'REGISTER';
    sessionId: string;
    phone: string;
    telegramBotUrl: string | null;
    /** The code went out by SMS; Telegram stays as the fallback. */
    sms?: boolean;
    debugCode?: string;
  };
  PassengerHome: {
    selectedAddress?: { address: string; lat: number; lng: number };
    /** Set by a service sheet's cross: close the food or intercity sheet too. */
    closeServiceSheet?: boolean;
  };
  PassengerProfile: undefined;
  FoodHome: undefined;
  Restaurant: { restaurantId: string; restaurantName: string };
  Cart: {
    restaurantId: string;
    restaurantName: string;
    merchantWhatsAppPhone?: string | null;
    items: Array<{ menuItemId: string; name: string; price: string; qty: number }>;
  };
  FoodCheckout: {
    restaurantId: string;
    restaurantName: string;
    merchantWhatsAppPhone?: string | null;
    total: string;
    items: Array<{ menuItemId: string; name: string; price: string; qty: number }>;
  };
  FoodOrderStatus: { orderId: string };
  FoodOrderHistory: undefined;
  IntercityHome: undefined;
  IntercityOffers: {
    fromCity: string;
    toCity: string;
    date: string;
    time: string;
    seats: string;
    baggage: string;
    maxPrice: string;
    comment?: string;
    /** Where to pick the passenger up, carried on to the booking. */
    pickup?: { address: string; coords: { lat: number; lng: number } | null };
  };
  IntercityBooking: {
    tripId: string;
    pickup?: { address: string; coords: { lat: number; lng: number } | null };
    fromCity: string;
    toCity: string;
    departureAt: string;
    departWhenFull?: boolean;
    driverName: string;
    driverCancelCount?: number;
    driverVerified?: boolean;
    car: string;
    pricePerSeat: string;
    seatCapacity: number;
    seatsRemaining: number;
    stops: string[];
    womenOnly: boolean;
    baggageSpace: boolean;
    allowAnimals: boolean;
  };
  IntercityTripStatus: { bookingId: string };
  IntercityOrderStatus: { orderId: string };
  IntercityChat: { threadType: 'ORDER' | 'BOOKING' | 'TRIP'; threadId: string; title?: string };
  FavoriteAddresses: undefined;
  RideDetails: { rideId: string };
  ChatScreen: { rideId: string };
  DriverHome: undefined;
  FoodDeliveries: undefined;
  DriverProfile: undefined;
  DriverBalance: undefined;
  /** focus 'car': opened to add the car before going online for the first time. */
  DriverDocuments: { focus?: 'car' } | undefined;
  MerchantDashboard: undefined;
  MerchantSettings: undefined;
  MerchantOrders: { orderId?: string } | undefined;
  MenuEditor: undefined;
  IntercityTrip: { tripId?: string } | undefined;
  IntercityRequests: undefined;
  IntercityMyTrips: undefined;
  IntercityDriverOrder: { orderId: string };
  RideHistory: undefined;
  PassengerCashback: undefined;
  CargoHome: undefined;
  CargoOrderStatus: { orderId: string };
  CargoDriver: undefined;
  Notifications: undefined;
  Messages: undefined;
  Guide: { role: GuideRole } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

// Passenger service steps draw themselves as a sheet over the screen below
// (ServiceScreen asSheet), so the route must not paint or animate itself.
const sheetOptions = {
  presentation: 'transparentModal',
  animation: 'none',
  gestureEnabled: false,
  contentStyle: { backgroundColor: 'transparent' },
} as const;

export const AppNavigator: React.FC = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [initialRoute, setInitialRoute] = useState<keyof RootStackParamList>('Login');

  useEffect(() => {
    let mounted = true;
    loadAuth().then((auth) => {
      if (!mounted) return;
      if (auth) {
        setAuthToken(auth.accessToken);
        if (['DRIVER', 'DRIVER_TAXI', 'COURIER', 'DRIVER_INTERCITY'].includes(auth.role)) {
          setInitialRoute('DriverHome');
        } else if (auth.role === 'MERCHANT') {
          setInitialRoute('MerchantDashboard');
        } else {
          setInitialRoute('PassengerHome');
        }
        registerPushToken().catch(() => null);
      }
      setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // The native splash stays up while this resolves (see App.tsx).
  if (isLoading) {
    return null;
  }

  return (
    <Stack.Navigator
      initialRouteName={initialRoute}
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: {
          backgroundColor: colors.bg,
        },
      }}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="VerifyPhone" component={VerifyPhoneScreen} />
      <Stack.Screen name="PassengerHome" component={PassengerHomeScreen} />
      <Stack.Screen name="PassengerProfile" component={PassengerProfileScreen} options={sheetOptions} />
      <Stack.Screen
        name="FoodHome"
        component={FoodHomeScreen}
        options={{ animation: 'fade_from_bottom' }}
      />
      <Stack.Screen name="Restaurant" component={RestaurantScreen} options={sheetOptions} />
      <Stack.Screen name="Cart" component={CartScreen} options={sheetOptions} />
      <Stack.Screen name="FoodCheckout" component={FoodCheckoutScreen} options={sheetOptions} />
      <Stack.Screen name="FoodOrderStatus" component={FoodOrderStatusScreen} options={sheetOptions} />
      <Stack.Screen name="FoodOrderHistory" component={FoodOrderHistoryScreen} options={sheetOptions} />
      <Stack.Screen
        name="IntercityHome"
        component={IntercityHomeScreen}
        options={{ animation: 'fade_from_bottom' }}
      />
      <Stack.Screen name="IntercityOffers" component={IntercityOffersScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityBooking" component={IntercityBookingScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityTripStatus" component={IntercityTripStatusScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityOrderStatus" component={IntercityOrderStatusScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityChat" component={IntercityChatScreen} />
      <Stack.Screen
        name="FavoriteAddresses"
        component={FavoriteAddressesScreen}
        options={sheetOptions}
      />
      <Stack.Screen name="RideDetails" component={RideDetailsScreen} />
      <Stack.Screen name="ChatScreen" component={ChatScreen} />
      <Stack.Screen name="DriverHome" component={DriverHomeScreen} />
      <Stack.Screen name="FoodDeliveries" component={FoodDeliveriesScreen} options={sheetOptions} />
      <Stack.Screen name="DriverProfile" component={DriverProfileScreen} options={sheetOptions} />
      <Stack.Screen name="DriverBalance" component={DriverBalanceScreen} options={sheetOptions} />
      <Stack.Screen name="DriverDocuments" component={DriverDocumentsScreen} options={sheetOptions} />
      <Stack.Screen name="MerchantDashboard" component={MerchantDashboardScreen} />
      <Stack.Screen name="MerchantSettings" component={MerchantSettingsScreen} />
      <Stack.Screen name="MerchantOrders" component={MerchantOrdersScreen} />
      <Stack.Screen name="MenuEditor" component={MenuEditorScreen} />
      <Stack.Screen name="IntercityTrip" component={IntercityTripScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityRequests" component={IntercityRequestsScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityMyTrips" component={IntercityMyTripsScreen} options={sheetOptions} />
      <Stack.Screen name="IntercityDriverOrder" component={IntercityDriverOrderScreen} options={sheetOptions} />
      <Stack.Screen name="CargoOrderStatus" component={CargoOrderStatusScreen} options={sheetOptions} />
      <Stack.Screen name="CargoDriver" component={CargoDriverScreen} options={sheetOptions} />
      <Stack.Screen
        name="RideHistory"
        component={RideHistoryScreen}
        options={sheetOptions}
      />
      <Stack.Screen name="PassengerCashback" component={PassengerCashbackScreen} options={sheetOptions} />
      <Stack.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={sheetOptions}
      />
      <Stack.Screen
        name="Messages"
        component={MessagesScreen}
        options={sheetOptions}
      />
      <Stack.Screen name="Guide" component={GuideScreen} options={{ animation: 'fade' }} />
    </Stack.Navigator>
  );
};
