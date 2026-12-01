// Push notifications: the box sends alerts (bottle not put back, lid opened
// while locked) straight to the parent's phone through Expo's push service.
//
// The app gets this phone's Expo push token and saves it on each of the
// parent's boxes (devices/{id}.notifyTokens), where the box can read it.

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { arrayRemove, arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { Platform } from 'react-native';
import { db } from './firebase';

// Show alerts even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let cachedToken: string | null = null;

/** This phone's push token, asking for permission the first time. null if not allowed or not possible. */
export async function getPushToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  if (!Device.isDevice) return null; // simulators can't receive push notifications

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('alerts', {
      name: 'Box alerts',
      importance: AndroidImportance.MAX,
    });
  }

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  try {
    cachedToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null; // e.g. offline; we try again next time
  }
  return cachedToken;
}

/** Make sure each box will send its alerts to this phone. */
export async function addPhoneToBoxes(boxes: { id: string; notifyTokens: string[] }[]) {
  const token = await getPushToken();
  if (!token) return;
  await Promise.all(
    boxes
      .filter((b) => !b.notifyTokens.includes(token))
      .map((b) => updateDoc(doc(db, 'devices', b.id), { notifyTokens: arrayUnion(token) }).catch(() => {})),
  );
}

/** Stop alerts to this phone, e.g. when signing out. */
export async function removePhoneFromBoxes(boxIds: string[]) {
  if (!cachedToken) return;
  const token = cachedToken;
  await Promise.all(
    boxIds.map((id) => updateDoc(doc(db, 'devices', id), { notifyTokens: arrayRemove(token) }).catch(() => {})),
  );
}
