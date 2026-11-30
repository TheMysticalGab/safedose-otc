// Wording for times, events and access decisions.

import { AccessDecision, DenyReason } from './accessPolicy';
import { BoxEvent, BoxPolicy, BoxStatus, isOnline } from './boxes';

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "3:40 PM", "Tomorrow 8:00 AM", "Sat, Nov 29, 8:00 AM" */
export function formatWhen(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  const tomorrow = new Date(now + 24 * 3600e3);
  const yesterday = new Date(now - 24 * 3600e3);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (sameDay(d, today)) return `Today ${time}`;
  if (sameDay(d, tomorrow)) return `Tomorrow ${time}`;
  if (sameDay(d, yesterday)) return `Yesterday ${time}`;
  const date = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${date}, ${time}`;
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function formatHoursValue(h: number): string {
  if (h === 0) return 'No minimum';
  if (h < 1) return `${Math.round(h * 60)} minutes`;
  return plural(h, 'hour');
}

/** One line per rule, e.g. ["At least 10 hours between doses", "Up to 2 doses a day", "For 3 days"]. */
export function describePolicy(p: Pick<BoxPolicy, 'minHoursBetween' | 'maxPerDay' | 'maxDays'>): string[] {
  const out: string[] = [];
  if (p.minHoursBetween > 0) out.push(`At least ${formatHoursValue(p.minHoursBetween)} between doses`);
  if (p.maxPerDay != null) out.push(`Up to ${plural(p.maxPerDay, 'dose')} in 24 hours`);
  if (p.maxDays != null) out.push(`For ${plural(p.maxDays, 'day')} in a row`);
  if (out.length === 0) out.push('No limits set');
  return out;
}

export const DENY_REASON: Record<DenyReason, string> = {
  no_policy: 'No medicine is set up',
  not_started: 'The schedule hasn’t started yet',
  course_over: 'The days of use are over',
  too_soon: 'Too soon after the last dose',
  daily_limit: 'Daily limit reached',
};

/** "Available now" / "Next dose Today 3:40 PM" / "Finished — ask a doctor before using longer". */
export function describeDecision(d: AccessDecision, now = Date.now()): { title: string; detail: string | null } {
  if (d.allowed) return { title: 'Next dose available now', detail: 'The button on the box will unlock it.' };
  if (d.reason === 'course_over') {
    return { title: 'Days of use are over', detail: 'The label says to ask a doctor before using it longer.' };
  }
  if (d.reason === 'no_policy') return { title: 'Not set up', detail: 'Choose a medicine and schedule.' };
  if (d.nextAllowedAt == null) {
    return { title: 'No more doses', detail: 'The days of use end before the next dose is allowed.' };
  }
  return { title: `Next dose ${formatWhen(d.nextAllowedAt, now)}`, detail: DENY_REASON[d.reason] };
}

export function describeStatus(s: BoxStatus | null, now = Date.now()): { text: string; tone: 'good' | 'caution' | 'danger' | 'neutral' } {
  if (!s) return { text: 'Waiting for the box', tone: 'neutral' };
  if (!isOnline(s, now)) return { text: 'Offline', tone: 'caution' };
  if (s.state === 'lid_open') return { text: 'Lid open', tone: 'caution' };
  if (s.state === 'unlocked') return { text: 'Unlocked', tone: 'caution' };
  return { text: 'Locked', tone: 'good' };
}

type EventStyle = { title: string; tone: 'good' | 'caution' | 'danger' | 'neutral'; icon: string };

const EVENTS: Record<string, EventStyle> = {
  box_linked: { title: 'Box linked to this account', tone: 'neutral', icon: '🔗' },
  policy_updated: { title: 'Medicine schedule saved', tone: 'neutral', icon: '📝' },
  access_granted: { title: 'Unlocked for a dose', tone: 'good', icon: '✅' },
  access_denied: { title: 'Request denied', tone: 'caution', icon: '⛔' },
  emergency_unlock: { title: 'Emergency unlock from the app', tone: 'caution', icon: '🔓' },
  lid_opened: { title: 'Lid opened', tone: 'neutral', icon: '📦' },
  lid_closed: { title: 'Lid closed', tone: 'neutral', icon: '📦' },
  box_locked: { title: 'Locked with the button', tone: 'good', icon: '🔒' },
  lock_refused: { title: 'Didn’t lock: bottle not in the box', tone: 'caution', icon: '⚠️' },
  unauthorized_open: { title: 'Opened while locked', tone: 'danger', icon: '🚨' },
  bottle_removed: { title: 'Bottle taken out', tone: 'neutral', icon: '⬆️' },
  bottle_returned: { title: 'Bottle put back', tone: 'good', icon: '⬇️' },
  return_overdue: { title: 'Bottle not put back in time', tone: 'danger', icon: '⏰' },
};

export function describeEvent(e: BoxEvent): EventStyle & { detail: string | null } {
  const style = EVENTS[e.type] ?? { title: e.type.replace(/_/g, ' '), tone: 'neutral', icon: '•' };
  let detail: string | null = null;
  if (e.type === 'access_denied') {
    const reason = DENY_REASON[e.reason as DenyReason] ?? e.reason ?? null;
    const next = e.nextAllowedAt ? `next dose ${formatWhen(e.nextAllowedAt.toMillis())}` : null;
    detail = [reason, next].filter(Boolean).join(' · ') || null;
  }
  return { ...style, detail };
}
