// The access rules a box enforces, and the check it runs when the button is
// pressed. This is the C++ copy of mobile-app/src/lib/accessPolicy.ts: keep
// the two in step. All times are milliseconds since 1970 (Unix time).

#pragma once
#include <stddef.h>
#include <stdint.h>

constexpr int NO_LIMIT = -1;
constexpr int64_t NEVER = -1;

struct AccessPolicy {
  double minHoursBetween;  // shortest gap between two doses; 0 = no minimum
  int maxPerDay;           // most doses in any rolling 24 hours, or NO_LIMIT
  int maxDays;             // days of use counted from startsAt, or NO_LIMIT
  int64_t startsAt;        // when the course of treatment starts
};

enum class DenyReason { None, NoPolicy, NotStarted, CourseOver, TooSoon, DailyLimit };

struct AccessDecision {
  bool allowed;
  DenyReason reason;
  int64_t nextAllowedAt;  // when the next dose is allowed, or NEVER
};

// The name the app uses for each reason (see DENY_REASON in the app).
const char *denyReasonName(DenyReason reason);

// When the course ends, or NEVER if it has no end.
int64_t courseEndsAt(const AccessPolicy &policy);

// Decide whether a dose may be given now.
//   policy  the parent's rules, or nullptr if none are set
//   grants  times of earlier doses, oldest first
AccessDecision checkAccess(const AccessPolicy *policy, const int64_t *grants, size_t count, int64_t now);
