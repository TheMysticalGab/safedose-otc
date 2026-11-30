#include "access_policy.h"

namespace {
constexpr int64_t HOUR = 60LL * 60 * 1000;
constexpr int64_t DAY = 24 * HOUR;

AccessDecision deny(DenyReason reason, int64_t next) { return {false, reason, next}; }
}  // namespace

const char *denyReasonName(DenyReason reason) {
  switch (reason) {
    case DenyReason::NoPolicy: return "no_policy";
    case DenyReason::NotStarted: return "not_started";
    case DenyReason::CourseOver: return "course_over";
    case DenyReason::TooSoon: return "too_soon";
    case DenyReason::DailyLimit: return "daily_limit";
    default: return "none";
  }
}

int64_t courseEndsAt(const AccessPolicy &policy) {
  return policy.maxDays == NO_LIMIT ? NEVER : policy.startsAt + policy.maxDays * DAY;
}

AccessDecision checkAccess(const AccessPolicy *policy, const int64_t *grants, size_t count, int64_t now) {
  if (!policy) return deny(DenyReason::NoPolicy, NEVER);
  if (now < policy->startsAt) return deny(DenyReason::NotStarted, policy->startsAt);

  const int64_t end = courseEndsAt(*policy);
  if (end != NEVER && now >= end) return deny(DenyReason::CourseOver, NEVER);

  // Grants are oldest first; ignore any in the future (e.g. clock changes).
  size_t past = 0;
  while (past < count && grants[past] <= now) past++;

  // Too soon after the last dose?
  int64_t tooSoonUntil = 0;
  if (past > 0 && policy->minHoursBetween > 0) {
    const int64_t next = grants[past - 1] + (int64_t)(policy->minHoursBetween * HOUR);
    if (now < next) tooSoonUntil = next;
  }

  // Too many doses in the last 24 hours? The next one is allowed once the
  // oldest dose that counts against the limit is 24 hours old.
  int64_t dailyUntil = 0;
  if (policy->maxPerDay > 0) {
    const size_t limit = (size_t)policy->maxPerDay;
    size_t first = past;  // first grant inside the 24-hour window
    while (first > 0 && grants[first - 1] > now - DAY) first--;
    if (past - first >= limit) dailyUntil = grants[past - limit] + DAY;
  }

  if (!tooSoonUntil && !dailyUntil) return {true, DenyReason::None, 0};

  const int64_t nextAllowedAt = tooSoonUntil > dailyUntil ? tooSoonUntil : dailyUntil;
  // A next dose after the course ends never comes.
  const int64_t next = (end != NEVER && nextAllowedAt >= end) ? NEVER : nextAllowedAt;
  return deny(dailyUntil >= tooSoonUntil ? DenyReason::DailyLimit : DenyReason::TooSoon, next);
}
