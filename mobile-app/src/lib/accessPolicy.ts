// The access rules a box enforces, and the check it runs when the button is
// pressed.
//
// This file has no imports on purpose: the ESP32 firmware implements the same
// check in C++, and the box simulator runs this file directly. Keep the two in
// step. All times are milliseconds since 1970 (Unix time).

export type AccessPolicy = {
  /** Shortest gap allowed between two doses. 0 = no minimum. */
  minHoursBetween: number;
  /** Most doses in any rolling 24 hours. null = no limit. */
  maxPerDay: number | null;
  /** Days of use allowed, counted from startsAt. null = no limit. */
  maxDays: number | null;
  /** When the course of treatment starts. */
  startsAt: number;
};

export type DenyReason = 'no_policy' | 'not_started' | 'course_over' | 'too_soon' | 'daily_limit';

export type AccessDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: DenyReason;
      /** When the next dose will be allowed. null = not until the parent changes the rules. */
      nextAllowedAt: number | null;
    };

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** When the course of treatment ends, or null if it has no end. */
export function courseEndsAt(policy: AccessPolicy): number | null {
  return policy.maxDays == null ? null : policy.startsAt + policy.maxDays * DAY;
}

/**
 * Decide whether a dose may be given now.
 *
 * @param grants times of earlier doses (boxes unlocked by the button), any order
 */
export function checkAccess(policy: AccessPolicy | null, grants: number[], now: number): AccessDecision {
  if (!policy) return { allowed: false, reason: 'no_policy', nextAllowedAt: null };
  if (now < policy.startsAt) return { allowed: false, reason: 'not_started', nextAllowedAt: policy.startsAt };

  const end = courseEndsAt(policy);
  if (end != null && now >= end) return { allowed: false, reason: 'course_over', nextAllowedAt: null };

  const past = grants.filter((t) => t <= now).sort((a, b) => a - b);

  // Too soon after the last dose?
  let tooSoonUntil = 0;
  const last = past[past.length - 1];
  if (last != null && policy.minHoursBetween > 0) {
    const next = last + policy.minHoursBetween * HOUR;
    if (now < next) tooSoonUntil = next;
  }

  // Too many doses in the last 24 hours? The next one is allowed once the
  // oldest dose that counts against the limit is 24 hours old.
  let dailyUntil = 0;
  if (policy.maxPerDay != null) {
    const inWindow = past.filter((t) => t > now - DAY);
    if (inWindow.length >= policy.maxPerDay) {
      dailyUntil = inWindow[inWindow.length - policy.maxPerDay] + DAY;
    }
  }

  if (!tooSoonUntil && !dailyUntil) return { allowed: true };

  const nextAllowedAt = Math.max(tooSoonUntil, dailyUntil);
  // A next dose after the course ends never comes.
  const next = end != null && nextAllowedAt >= end ? null : nextAllowedAt;
  return { allowed: false, reason: dailyUntil >= tooSoonUntil ? 'daily_limit' : 'too_soon', nextAllowedAt: next };
}
