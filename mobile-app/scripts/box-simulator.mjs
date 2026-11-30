// Pretends to be a SafeDose box, so the app can be tested without the hardware.
//
//   cd mobile-app && npm run box
//
// It behaves like the ESP32 firmware: it shows a pairing code until a parent
// links it, then reports its status, checks button presses against the
// schedule, and logs lid, bottle and alert events.

import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import readline from 'node:readline';
import { checkAccess } from '../src/lib/accessPolicy.ts';

const UNLOCK_WINDOW_MS = 30_000; // how long the lock stays open after a press
const HEARTBEAT_MS = 60_000;
const MAX_GRANTS_KEPT = 20;

const app = initializeApp({
  apiKey: 'AIzaSyB6KsL_a2tMxCV7sE68In5lWfKbgIhIcPQ',
  authDomain: 'safedose-otc.firebaseapp.com',
  projectId: 'safedose-otc',
  appId: '1:816757605162:web:62cc0f07023cc54c101453',
});
const db = getFirestore(app);
const { user } = await signInAnonymously(getAuth(app));
const boxRef = doc(db, 'devices', user.uid);

const box = {
  linked: false,
  name: '',
  policy: null,
  state: 'locked', // locked | unlocked | lid_open
  bottlePresent: true,
  grants: [], // ms
  lastCommandId: null,
  pairingCode: null,
  relockTimer: null,
  returnTimer: null,
};

const time = () => new Date().toLocaleTimeString();
const say = (msg) => console.log(`[${time()}] ${msg}`);

async function pushStatus() {
  if (!box.linked) return;
  await updateDoc(boxRef, {
    status: {
      state: box.state,
      bottlePresent: box.bottlePresent,
      lastSeen: Timestamp.now(),
      recentGrants: box.grants.map((t) => Timestamp.fromMillis(t)),
      lastCommandId: box.lastCommandId,
    },
  }).catch((e) => say(`Couldn't report status: ${e.code ?? e.message}`));
}

async function log(type, extra = {}) {
  if (!box.linked) return;
  await addDoc(collection(boxRef, 'events'), { type, at: Timestamp.now(), by: 'box', ...extra }).catch((e) =>
    say(`Couldn't log ${type}: ${e.code ?? e.message}`),
  );
}

async function showPairingCode() {
  for (let tries = 0; tries < 5; tries++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    try {
      await setDoc(doc(db, 'pairing', code), { deviceUid: user.uid, createdAt: Timestamp.now() });
      box.pairingCode = code;
      console.log(`\n  Not linked. In the app, tap "Link a box" and enter:  ${code}\n`);
      return;
    } catch {
      // Code already used by another box: pick another.
    }
  }
  say('Could not create a pairing code.');
}

function toPolicy(p) {
  if (!p) return null;
  return {
    minHoursBetween: p.minHoursBetween,
    maxPerDay: p.maxPerDay,
    maxDays: p.maxDays,
    startsAt: p.startsAt.toMillis(),
    returnMinutes: p.returnMinutes,
  };
}

function unlock(why) {
  box.state = 'unlocked';
  clearTimeout(box.relockTimer);
  box.relockTimer = setTimeout(() => {
    if (box.state === 'unlocked') {
      box.state = 'locked';
      say('Lid was not opened in time. Locked again.');
      pushStatus();
    }
  }, UNLOCK_WINDOW_MS);
  say(`🔓 Unlocked (${why}). Open the lid within ${UNLOCK_WINDOW_MS / 1000} s.`);
}

const actions = {
  async b() {
    say('Button pressed.');
    if (box.state !== 'locked') return say('Already unlocked.');
    const decision = checkAccess(box.policy, box.grants, Date.now());
    if (decision.allowed) {
      box.grants = [...box.grants, Date.now()].slice(-MAX_GRANTS_KEPT);
      unlock('dose allowed');
      await log('access_granted');
    } else {
      const next = decision.nextAllowedAt ? new Date(decision.nextAllowedAt).toLocaleString() : 'never';
      say(`⛔ Denied: ${decision.reason}. Next dose: ${next}`);
      await log('access_denied', {
        reason: decision.reason,
        nextAllowedAt: decision.nextAllowedAt ? Timestamp.fromMillis(decision.nextAllowedAt) : null,
      });
    }
    await pushStatus();
  },
  async o() {
    if (box.state === 'lid_open') return say('Lid is already open.');
    const forced = box.state === 'locked';
    box.state = 'lid_open';
    clearTimeout(box.relockTimer);
    say(forced ? '🚨 Lid forced open while locked!' : 'Lid opened.');
    await log(forced ? 'unauthorized_open' : 'lid_opened');
    await pushStatus();
  },
  async c() {
    if (box.state !== 'lid_open') return say('Lid is already closed.');
    box.state = 'locked';
    say('🔒 Lid closed and locked.');
    await log('lid_closed');
    await pushStatus();
  },
  async r() {
    if (!box.bottlePresent) return say('The bottle is already out.');
    if (box.state !== 'lid_open') return say('Open the lid first (o).');
    box.bottlePresent = false;
    const minutes = box.policy?.returnMinutes ?? 10;
    say(`Bottle taken out. Put it back within ${minutes} min.`);
    clearTimeout(box.returnTimer);
    box.returnTimer = setTimeout(async () => {
      if (!box.bottlePresent) {
        say('⏰ Bottle not put back in time. Alerting the parent.');
        await log('return_overdue');
      }
    }, minutes * 60_000);
    await log('bottle_removed');
    await pushStatus();
  },
  async t() {
    if (box.bottlePresent) return say('The bottle is already inside.');
    if (box.state !== 'lid_open') return say('Open the lid first (o).');
    box.bottlePresent = true;
    clearTimeout(box.returnTimer);
    say('Bottle put back.');
    await log('bottle_returned');
    await pushStatus();
  },
  s() {
    const p = box.policy;
    console.log({
      linked: box.linked,
      name: box.name,
      state: box.state,
      bottlePresent: box.bottlePresent,
      policy: p ? `${p.minHoursBetween} h apart, ${p.maxPerDay ?? '∞'}/day, ${p.maxDays ?? '∞'} days` : null,
      doses: box.grants.map((t) => new Date(t).toLocaleString()),
    });
  },
  async q() {
    if (box.pairingCode) await deleteDoc(doc(db, 'pairing', box.pairingCode)).catch(() => {});
    say(box.linked ? 'Box switched off. Each run is a new box, so unlink this one in the app.' : 'Box switched off.');
    process.exit(0);
  },
};

// Follow the box's own document: linking, schedule changes and app commands.
onSnapshot(
  boxRef,
  async (snap) => {
    if (!snap.exists()) {
      if (box.linked) say('Unlinked from the app.');
      box.linked = false;
      box.policy = null;
      if (!box.pairingCode) await showPairingCode();
      return;
    }
    const data = snap.data();
    if (!box.linked) {
      box.linked = true;
      say(`✅ Linked by a parent as "${data.name}".`);
      if (box.pairingCode) await deleteDoc(doc(db, 'pairing', box.pairingCode)).catch(() => {});
      box.pairingCode = null;
      box.lastCommandId = data.command?.id ?? null; // ignore commands from before linking
      await pushStatus();
    }
    box.name = data.name;
    const policy = toPolicy(data.policy);
    if (JSON.stringify(policy) !== JSON.stringify(box.policy)) {
      box.policy = policy;
      say(policy ? `Schedule received for ${data.policy.medicine.name}.` : 'No schedule yet.');
    }
    if (data.command?.id && data.command.id !== box.lastCommandId) {
      box.lastCommandId = data.command.id;
      if (data.command.type === 'unlock' && box.state === 'locked') unlock('emergency unlock from the app');
      await log('emergency_unlock');
      await pushStatus();
    }
  },
  (e) => say(`Lost connection: ${e.code ?? e.message}`),
);

setInterval(pushStatus, HEARTBEAT_MS);

console.log(`SafeDose box simulator. Box ID ${user.uid}
Keys:  b = press button   o = open lid   c = close lid
       r = take bottle out   t = put bottle back   s = show state   q = quit`);

readline.emitKeypressEvents(process.stdin);
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on('keypress', (_s, key) => {
  if (key?.ctrl && key.name === 'c') return actions.q();
  const action = actions[key?.name];
  if (action) Promise.resolve(action()).catch((e) => say(`Error: ${e.message}`));
});
