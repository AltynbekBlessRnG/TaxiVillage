import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { apiClient } from '../api/client';
import { loadAuth } from '../storage/authStorage';
import { saveNotificationToInbox } from '../storage/notificationsInbox';
import { navigateRoot } from '../navigation/rootNavigation';

const DEFAULT_CHANNEL_ID = 'taxivillage-default';

let initialized = false;

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    // With the app open the offer card already rings and buzzes; a banner on
    // top of it would only cover the card the driver has seconds to read.
    if (notification.request.content.data?.type === 'RIDE_OFFER') {
      return {
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
      };
    }
    return {
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    };
  },
});

function getProjectId() {
  return (
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
    (Constants.expoConfig?.extra as any)?.eas?.projectId ||
    (Constants as any).easConfig?.projectId ||
    null
  );
}

async function persistNotificationEvent(
  notification:
    | Notifications.Notification
    | Notifications.NotificationResponse['notification'],
  source: 'push' | 'local',
) {
  const id = notification.request.identifier;
  const title = notification.request.content.title || 'Zhetysu Go';
  const body = notification.request.content.body || '';
  const data = (notification.request.content.data || {}) as Record<string, unknown>;

  await saveNotificationToInbox({
    id,
    title,
    body,
    data,
    source,
  });
}

function openNotificationTarget(data: Record<string, unknown>) {
  const type = typeof data.type === 'string' ? data.type : null;
  const rideId = typeof data.rideId === 'string' ? data.rideId : null;
  const courierOrderId = typeof data.courierOrderId === 'string' ? data.courierOrderId : null;
  const orderId = typeof data.orderId === 'string' ? data.orderId : null;
  const bookingId = typeof data.bookingId === 'string' ? data.bookingId : null;
  const tripId = typeof data.tripId === 'string' ? data.tripId : null;
  const threadType =
    data.threadType === 'ORDER' || data.threadType === 'BOOKING' || data.threadType === 'TRIP'
      ? data.threadType
      : null;
  const threadId = typeof data.threadId === 'string' ? data.threadId : null;

  // The driver screen picks the still-open offer up from the server.
  if (type === 'RIDE_OFFER') {
    return navigateRoot('DriverHome', undefined);
  }

  // Cargo: the client sees offers and progress, drivers the board.
  if ((type === 'CARGO_OFFER' || type === 'CARGO_STATUS' || type === 'CARGO_REOPENED') && orderId) {
    return navigateRoot('CargoOrderStatus', { orderId });
  }
  if (type === 'CARGO_NEW' || type === 'CARGO_ASSIGNED' || type === 'CARGO_DECLINED' || type === 'CARGO_CANCELED') {
    return navigateRoot('CargoDriver', undefined);
  }

  if (type === 'CHAT_MESSAGE' && rideId) {
    return navigateRoot('ChatScreen', { rideId });
  }

  if (type === 'INTERCITY_CHAT_MESSAGE' && threadType && threadId) {
    return navigateRoot('IntercityChat', { threadType, threadId });
  }

  if (type === 'INTERCITY_TRIP_INVITE' && orderId) {
    return navigateRoot('IntercityOrderStatus', { orderId });
  }

  if (type === 'INTERCITY_ORDER_STATUS' && orderId) {
    return navigateRoot('IntercityOrderStatus', { orderId });
  }

  if (type === 'INTERCITY_TRIP_STATUS' && bookingId) {
    return navigateRoot('IntercityTripStatus', { bookingId });
  }

  if (type === 'INTERCITY_TRIP_STATUS' && tripId) {
    return navigateRoot('IntercityTrip', { tripId });
  }

  if (type === 'FOOD_ORDER_STATUS' && orderId) {
    return navigateRoot('FoodOrderStatus', { orderId });
  }

  if (type === 'FOOD_ORDER_CREATED') {
    return navigateRoot('MerchantOrders', undefined);
  }

  if (
    (type === 'FOOD_DELIVERY_AVAILABLE' ||
      type === 'FOOD_DELIVERY_ASSIGNED') &&
    orderId
  ) {
    return navigateRoot('FoodDeliveries', undefined);
  }

  if (type === 'FOOD_ORDER_STALLED' && orderId) {
    return navigateRoot('FoodOrderStatus', { orderId });
  }

  if (courierOrderId || rideId) {
    return navigateRoot('PassengerHome', {});
  }

  return false;
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') {
    return;
  }

  await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
    name: 'Zhetysu Go',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#38BDF8',
  });
}

let notificationPermissionRequest: Promise<boolean> | null = null;

// Shared by everything that asks right after login. Android shows one
// permission dialog at a time and drops a second request made while the first
// is open, so a screen that wants to ask for something else waits on this.
export function ensureNotificationPermission(): Promise<boolean> {
  if (!notificationPermissionRequest) {
    notificationPermissionRequest = (async () => {
      await ensureAndroidChannel();
      const current = await Notifications.getPermissionsAsync();
      if (current.status === 'granted') {
        return true;
      }
      if (!current.canAskAgain) {
        return false;
      }
      const requested = await Notifications.requestPermissionsAsync();
      return requested.status === 'granted';
    })().finally(() => {
      notificationPermissionRequest = null;
    });
  }
  return notificationPermissionRequest;
}

export async function registerPushToken(): Promise<string | null> {
  const auth = await loadAuth();
  if (!auth?.accessToken) {
    return null;
  }

  if (!(await ensureNotificationPermission())) {
    return null;
  }

  const projectId = getProjectId();
  if (!projectId) {
    console.warn('Push notifications skipped: missing Expo projectId');
    return null;
  }

  const expoPushToken = await Notifications.getExpoPushTokenAsync({ projectId });
  const token = expoPushToken.data;

  if (!token) {
    return null;
  }

  await apiClient.post('/users/push-token', {
    pushToken: token,
  });

  return token;
}

export async function initializeNotifications(): Promise<void> {
  if (initialized) {
    return;
  }
  initialized = true;

  await ensureAndroidChannel();

  Notifications.addNotificationReceivedListener((notification) => {
    void persistNotificationEvent(notification, 'push');
  });

  Notifications.addNotificationResponseReceivedListener((response) => {
    void persistNotificationEvent(response.notification, 'push');
    const data = (response.notification.request.content.data || {}) as Record<string, unknown>;
    openNotificationTarget(data);
  });
}

export async function sendLocalNotification(
  title = 'Zhetysu Go',
  body = '',
  data: Record<string, unknown> = {},
): Promise<void> {
  await ensureAndroidChannel();
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data,
      sound: true,
    },
    trigger: null,
  });
}

export const NOTIFICATION_TYPES = {
  DRIVER_ASSIGNED: 'DRIVER_ASSIGNED',
  DRIVER_ARRIVED: 'DRIVER_ARRIVED',
  RIDE_STARTED: 'RIDE_STARTED',
  RIDE_COMPLETED: 'RIDE_COMPLETED',
} as const;
