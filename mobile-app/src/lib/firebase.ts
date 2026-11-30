// Connects the app to the SafeDose Firebase project.
//
// This config only identifies the project; it isn't a secret. What protects
// the data is backend/firestore.rules.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyB6KsL_a2tMxCV7sE68In5lWfKbgIhIcPQ',
  authDomain: 'safedose-otc.firebaseapp.com',
  projectId: 'safedose-otc',
  storageBucket: 'safedose-otc.firebasestorage.app',
  messagingSenderId: '816757605162',
  appId: '1:816757605162:web:62cc0f07023cc54c101453',
};

// Fast Refresh re-runs this file, so reuse the app if it already exists.
const firstLoad = getApps().length === 0;
export const app = firstLoad ? initializeApp(firebaseConfig) : getApp();

// Keep the parent signed in between app launches.
export const auth: Auth = firstLoad
  ? initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) })
  : getAuth(app);

export const db = getFirestore(app);
