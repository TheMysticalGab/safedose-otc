// Reading and changing lockboxes in Firestore. The data model and who may
// change what are described in backend/firestore.rules.

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AccessPolicy } from './accessPolicy';
import { auth, db } from './firebase';

export type BoxState = 'locked' | 'unlocked' | 'lid_open';

/** Written only by the box. */
export type BoxStatus = {
  state: BoxState;
  bottlePresent: boolean | null;
  lastSeen: Timestamp | null;
  /** Recent doses (button unlocks), kept by the box. */
  recentGrants: Timestamp[];
  lastCommandId?: string;
};

export type Medicine = {
  setId: string;
  name: string;
  genericName: string | null;
  manufacturer: string | null;
  matchedBy: 'barcode' | 'ndc' | 'search';
  ndc: string | null;
};

/** Set by the parent after checking the label. */
export type BoxPolicy = {
  medicine: Medicine;
  /** Who the rules are for, e.g. "Adults and children 12 years and over", or "Custom". */
  forGroup: string;
  dose: string | null;
  minHoursBetween: number;
  maxPerDay: number | null;
  maxDays: number | null;
  startsAt: Timestamp;
  /** Minutes the bottle may be out before the parent is alerted. */
  returnMinutes: number;
  verifiedAt: Timestamp;
};

export type Box = {
  id: string;
  ownerUid: string;
  name: string;
  policy: BoxPolicy | null;
  status: BoxStatus | null;
  /** The last request sent from the app. Done once status.lastCommandId matches. */
  command: { id: string; type: 'unlock' } | null;
  /** Expo push tokens of the phones the box sends alerts to. */
  notifyTokens: string[];
};

export type EventType =
  | 'box_linked'
  | 'policy_updated'
  | 'access_granted'
  | 'access_denied'
  | 'emergency_unlock'
  | 'lid_opened'
  | 'lid_closed'
  | 'box_locked'
  | 'lock_refused'
  | 'unauthorized_open'
  | 'bottle_removed'
  | 'bottle_returned'
  | 'return_overdue';

export type BoxEvent = {
  id: string;
  type: EventType | string;
  at: Timestamp;
  by?: 'box' | 'parent';
  reason?: string;
  nextAllowedAt?: Timestamp | null;
};

/** A box is online if it has checked in within the last 3 minutes (it checks in every minute). */
export const ONLINE_MS = 3 * 60 * 1000;
export const isOnline = (s: BoxStatus | null, now = Date.now()) =>
  !!s?.lastSeen && now - s.lastSeen.toMillis() < ONLINE_MS;

const uid = () => {
  const u = auth.currentUser?.uid;
  if (!u) throw new Error('Not signed in');
  return u;
};

const boxRef = (id: string) => doc(db, 'devices', id);
const eventsRef = (id: string) => collection(db, 'devices', id, 'events');

function toBox(id: string, data: Record<string, unknown>): Box {
  return {
    id,
    ownerUid: data.ownerUid as string,
    name: (data.name as string) || 'SafeDose box',
    policy: (data.policy as BoxPolicy) ?? null,
    status: (data.status as BoxStatus) ?? null,
    command: (data.command as Box['command']) ?? null,
    notifyTokens: (data.notifyTokens as string[]) ?? [],
  };
}

export function watchMyBoxes(onChange: (boxes: Box[]) => void, onError: (e: Error) => void) {
  const q = query(collection(db, 'devices'), where('ownerUid', '==', uid()));
  return onSnapshot(
    q,
    (snap) => onChange(snap.docs.map((d) => toBox(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name))),
    onError,
  );
}

export function watchBox(id: string, onChange: (box: Box | null) => void, onError: (e: Error) => void) {
  return onSnapshot(boxRef(id), (d) => onChange(d.exists() ? toBox(d.id, d.data()) : null), onError);
}

export function watchEvents(
  id: string,
  max: number,
  onChange: (events: BoxEvent[]) => void,
  onError: (e: Error) => void,
) {
  const q = query(eventsRef(id), orderBy('at', 'desc'), limit(max));
  return onSnapshot(q, (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BoxEvent)), onError);
}

const logEvent = (boxId: string, type: EventType) =>
  addDoc(eventsRef(boxId), { type, at: Timestamp.now(), by: 'parent' });

export class PairingError extends Error {}

/** Link the box showing this 6-digit code to the signed-in parent. */
export async function linkBox(code: string, name: string): Promise<string> {
  const pairing = await getDoc(doc(db, 'pairing', code));
  const deviceUid = pairing.exists() ? (pairing.data().deviceUid as string) : null;
  if (!deviceUid) throw new PairingError('No box is showing that code. Check the code on the box and try again.');

  const existing = await getDoc(boxRef(deviceUid)).catch(() => null);
  if (existing?.exists()) throw new PairingError('That box is already linked to an account.');

  await setDoc(boxRef(deviceUid), {
    ownerUid: uid(),
    name: name.trim() || 'SafeDose box',
    pairingCode: code,
    createdAt: serverTimestamp(),
    policy: null,
  });
  await deleteDoc(doc(db, 'pairing', code));
  await logEvent(deviceUid, 'box_linked');
  return deviceUid;
}

export async function savePolicy(boxId: string, policy: Omit<BoxPolicy, 'verifiedAt'>) {
  await updateDoc(boxRef(boxId), { policy: { ...policy, verifiedAt: Timestamp.now() } });
  await logEvent(boxId, 'policy_updated');
}

/** Ask the box to unlock now. It doesn't count as a dose. */
export async function emergencyUnlock(boxId: string) {
  const id = `${Date.now()}`;
  await updateDoc(boxRef(boxId), { command: { id, type: 'unlock', requestedAt: serverTimestamp() } });
}

export async function renameBox(boxId: string, name: string) {
  await updateDoc(boxRef(boxId), { name: name.trim() || 'SafeDose box' });
}

/** Delete every event in the box's activity log. */
export async function clearEvents(boxId: string) {
  // A batch can hold up to 500 deletes, so clear the log in chunks.
  for (;;) {
    const snap = await getDocs(query(eventsRef(boxId), limit(400)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

/** Unlink the box. Its event log stays in the database. */
export async function removeBox(boxId: string) {
  await deleteDoc(boxRef(boxId));
}

/** The policy in the form the rule engine uses. */
export function toAccessPolicy(p: BoxPolicy | null): AccessPolicy | null {
  if (!p) return null;
  return {
    minHoursBetween: p.minHoursBetween,
    maxPerDay: p.maxPerDay,
    maxDays: p.maxDays,
    startsAt: p.startsAt.toMillis(),
  };
}

export const grantTimes = (s: BoxStatus | null) => (s?.recentGrants ?? []).map((t) => t.toMillis());
