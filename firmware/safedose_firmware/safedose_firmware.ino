// SafeDose OTC box firmware
//
// Step 1: connect to Wi-Fi and Firebase, and link the box to the app.
// Step 2: the push button asks for a dose, checked against the schedule set
//         in the app. (The lock itself comes with the servo.)
// Step 3: the reed switch reports when the lid opens and closes, and raises
//         an alert if it opens while the box is locked.
// Step 4: the ultrasonic sensor sees whether the bottle is in place, and
//         alerts the parent if it isn't put back in time.
// Step 5: the servo moves the bolt to lock and unlock the box.
// Step 6: the screen shows the pairing code, lock state, next dose and bottle.
//
// How a dose works:
//   1. Press the button. If the schedule allows a dose, the box unlocks.
//   2. Take the bottle out, use it, and put it back.
//   3. Press the button again to lock. The box only locks if the bottle is
//      back inside. If the lid is never opened, it locks itself after 30 s.
// The lid switch only raises an alert if the lid opens while the box is locked.
//
// The built-in LED shows what the box is doing:
//   fast blink    connecting to Wi-Fi and Firebase
//   slow blink    online, waiting to be linked (the code is in the Serial Monitor)
//   solid on      linked to the app, locked
//   steady blink  unlocked (press the button again to lock)
//   flicker       request denied, or can't lock without the bottle (2 seconds),
//                 or lid open while locked (until closed)
//
// Alerts (lid opened while locked, bottle not put back in time) are also sent
// to the parent's phone as push notifications.
//
// Open the Serial Monitor at 115200 baud to see messages. Type:
//   b  press the button      s  show status
//   p  check the button and lid wiring for 10 seconds
//   d  show the ultrasonic distance for 10 seconds
//   c  calibrate the bottle sensor (do this with the box EMPTY)
//   u  move the servo to unlocked, l  move it to locked (testing only, nothing is logged)
//   a  then a number, e.g. a120: move the servo to that angle (for finding the right angles)
//   r  forget this box and start over as a new one
//
// Libraries: ArduinoJson, ESP32Servo and Adafruit ILI9341 (Library Manager). Board: "ESP32 Dev Module".
// Wi-Fi name and password go in secrets.h (copy secrets.example.h).

#include <ESP32Servo.h>
#include <Preferences.h>
#include <WiFi.h>
#include <algorithm>
#include <esp_timer.h>
#include <soc/gpio_reg.h>

#include "access_policy.h"
#include "cloud.h"
#include "config.h"
#include "display.h"
#include "secrets.h"

// --- State ---------------------------------------------------------------

// Read by the LED task as well as the main loop.
enum class Led { Connecting, WaitingToLink, Linked };
volatile Led led = Led::Connecting;
volatile uint32_t flickerUntil = 0;

bool linked = false;
bool restored = false;  // doses reloaded from the app after a restart
String boxName;
String pairingCode;
String lastCommandId;  // the last request from the app the box has handled
uint32_t lastPollAt = 0;
uint32_t lastHeartbeatAt = 0;

// The schedule set in the app.
bool hasPolicy = false;
AccessPolicy policy;
String medicineName;

// Recent doses, oldest first, in ms since 1970.
int64_t grants[MAX_GRANTS];
size_t grantCount = 0;

volatile bool unlocked = false;
uint32_t unlockedAt = 0;
bool lidOpenedSinceUnlock = false;

// The lid, from the reed switch.
volatile bool lidOpen = false;
volatile bool lidForced = false;  // opened while locked
bool lidReading = false;          // last raw reading
uint32_t lidChangedAt = 0;        // when the raw reading last changed

// The bottle, from the ultrasonic sensor.
float emptyCm = 0;        // distance to the far wall with the box empty; 0 = not calibrated
int bottleState = -1;     // 1 = present, 0 = taken out, -1 = unknown
int bottleCandidate = -1; // a new reading must repeat before it counts
int bottleRepeats = 0;
uint32_t lastBottleCheckAt = 0;
uint32_t bottleOutSince = 0;
bool overdueSent = false;
int returnMinutes = 1;    // from the schedule

// Phones to alert (Expo push tokens), set by the app.
std::vector<String> notifyTokens;

Preferences prefs;
Servo lockServo;

String boxPath() { return "devices/" + cloud::boxId(); }

// --- Button ----------------------------------------------------------------
//
// Talking to Firebase blocks the loop for up to a second, so the button uses
// an interrupt: a press is caught the moment it happens, and handled when the
// loop comes round. It only counts a press when the button had been released
// for at least 50 ms, which ignores the contact "bounce" of a press or release.

volatile bool buttonPressed = false;
volatile bool buttonArmed = true;  // false from a press until the button is let go
volatile uint32_t releasedSince = 0;

void IRAM_ATTR onButtonChange() {
  // Read the pin and clock directly: these are safe in an interrupt.
  const uint32_t now = esp_timer_get_time() / 1000;
  const bool down = !(REG_READ(GPIO_IN_REG) & (1UL << PIN_BUTTON));
  if (!down) {
    releasedSince = now;
    buttonArmed = true;
  } else if (buttonArmed && now - releasedSince >= 50) {
    buttonPressed = true;
    buttonArmed = false;
  }
}

// --- LED -----------------------------------------------------------------
//
// The LED runs in its own task, so it keeps blinking while the main loop is
// busy talking to Firebase (which can take a second or more).

void updateLed() {
  const uint32_t t = millis();
  bool on;
  if ((int32_t)(flickerUntil - t) > 0 || lidForced) {
    on = (t / 60) % 2;
  } else if (unlocked || lidOpen) {
    on = (t / 400) % 2;
  } else {
    switch (led) {
      case Led::Connecting: on = (t / 150) % 2; break;
      case Led::WaitingToLink: on = (t / 1000) % 2; break;
      default: on = true; break;
    }
  }
  digitalWrite(PIN_STATUS_LED, on ? HIGH : LOW);
}

void ledTask(void *) {
  for (;;) {
    updateLed();
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void pause(uint32_t ms) { delay(ms); }

// "3 h 12 min", "45 min", "less than a minute"
String formatWait(int64_t ms) {
  const int64_t minutes = (ms + 59999) / 60000;
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return String((int)minutes) + " min";
  const int64_t hours = minutes / 60;
  if (hours < 48) return String((int)hours) + " h " + String((int)(minutes % 60)) + " min";
  return String((int)(hours / 24)) + " days";
}

// --- Wi-Fi ---------------------------------------------------------------

void connectWiFi() {
  const Led before = led;  // restored once connected
  led = Led::Connecting;
  Screen screen;
  screen.headline = "Wi-Fi";
  screen.line1 = "Connecting to";
  screen.line2 = WIFI_SSID;
  displayShow(screen);
  Serial.printf("Connecting to Wi-Fi \"%s\"", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    pause(500);
    Serial.print('.');
    if (millis() - start > 20000) {
      Serial.println("\nStill not connected. Check WIFI_SSID and WIFI_PASSWORD in secrets.h,");
      Serial.println("and that the network is 2.4 GHz. Trying again...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      start = millis();
    }
  }
  Serial.printf("\nConnected to Wi-Fi. IP address %s\n", WiFi.localIP().toString().c_str());
  led = before;
}

// --- Firestore -----------------------------------------------------------

// Tell the app the box's state. The bottle is unknown until the sensor is calibrated.
bool reportStatus() {
  JsonDocument body;
  JsonObject status = body["fields"]["status"]["mapValue"]["fields"].to<JsonObject>();
  fv::setString(status, "state", lidOpen ? "lid_open" : unlocked ? "unlocked" : "locked");
  if (bottleState < 0) fv::setNull(status, "bottlePresent");
  else status["bottlePresent"]["booleanValue"] = bottleState == 1;
  fv::setTimestamp(status, "lastSeen", nowMs());
  JsonObject list = status["recentGrants"]["arrayValue"].to<JsonObject>();
  if (grantCount) {
    JsonArray values = list["values"].to<JsonArray>();
    for (size_t i = 0; i < grantCount; i++) values.add<JsonObject>()["timestampValue"] = fv::formatTimestamp(grants[i]);
  }
  if (lastCommandId.length()) fv::setString(status, "lastCommandId", lastCommandId);
  else fv::setNull(status, "lastCommandId");
  lastHeartbeatAt = millis();
  return cloud::updateFields(boxPath(), "status", body) == 200;
}

// `nextAllowedAt`: 0 = leave out, NEVER = no next dose.
void logEvent(const char *type, const char *reason = nullptr, int64_t nextAllowedAt = 0) {
  JsonDocument body;
  JsonObject fields = body["fields"].to<JsonObject>();
  fv::setString(fields, "type", type);
  fv::setTimestamp(fields, "at", nowMs());
  fv::setString(fields, "by", "box");
  if (reason) fv::setString(fields, "reason", reason);
  if (nextAllowedAt == NEVER) fv::setNull(fields, "nextAllowedAt");
  else if (nextAllowedAt) fv::setTimestamp(fields, "nextAllowedAt", nextAllowedAt);
  cloud::addDocument(boxPath() + "/events", body);
}

// Remove this box's pairing code, plus any left over from before a restart.
// Not needed after linking: the app deletes the code when it links the box.
void deletePairingCodes() {
  const String saved = prefs.getString("code", "");
  if (pairingCode.length()) cloud::deleteDocument("pairing/" + pairingCode);
  if (saved.length() && saved != pairingCode) cloud::deleteDocument("pairing/" + saved);
  prefs.remove("code");
  pairingCode = "";
}

void showPairingCode() {
  deletePairingCodes();
  for (int attempt = 0; attempt < 5; attempt++) {
    const String code = String(100000 + esp_random() % 900000);
    JsonDocument body;
    JsonObject fields = body["fields"].to<JsonObject>();
    fv::setString(fields, "deviceUid", cloud::boxId());
    fv::setTimestamp(fields, "createdAt", nowMs());
    if (cloud::createDocument("pairing/" + code, body) == 200) {
      pairingCode = code;
      prefs.putString("code", code);
      Serial.println();
      Serial.println("  ==============================================");
      Serial.printf("   Pairing code:  %s\n", code.c_str());
      Serial.println("   In the app, tap \"Link a box\" and enter it.");
      Serial.println("  ==============================================");
      Serial.println();
      return;
    }
    // Another box may be using that code: pick another.
  }
  Serial.println("Couldn't create a pairing code. Retrying soon.");
}

void printPolicy() {
  if (!hasPolicy) {
    Serial.println("No medicine set up yet. In the app, open the box and tap \"Scan the medicine\".");
    return;
  }
  Serial.printf("Schedule for %s: ", medicineName.c_str());
  if (policy.minHoursBetween > 0) Serial.printf("at least %g h apart, ", policy.minHoursBetween);
  if (policy.maxPerDay != NO_LIMIT) Serial.printf("up to %d a day, ", policy.maxPerDay);
  if (policy.maxDays != NO_LIMIT) Serial.printf("for %d days", policy.maxDays);
  else Serial.print("no day limit");
  Serial.println();
}

// The phones that get this box's alerts.
void readNotifyTokens(JsonVariantConst fields) {
  std::vector<String> tokens;
  for (JsonVariantConst v : fields["notifyTokens"]["arrayValue"]["values"].as<JsonArrayConst>()) {
    const String t = v["stringValue"] | "";
    if (t.length()) tokens.push_back(t);
  }
  if (tokens.size() != notifyTokens.size()) {
    Serial.printf("Alerts go to %u phone(s).\n", (unsigned)tokens.size());
  }
  notifyTokens = tokens;
}

// Buzz the parent's phone.
void alertParent(const String &message) {
  if (notifyTokens.empty()) {
    Serial.println("(No phone to alert yet: open the app on the parent's phone and allow notifications.)");
    return;
  }
  const int status = cloud::sendPush(notifyTokens, "SafeDose: " + boxName, message);
  Serial.println(status == 200 ? "Alert sent to the parent's phone." : "Couldn't send the alert to the phone.");
}

// Read the schedule from the box's document.
void readPolicy(JsonVariantConst fields) {
  JsonVariantConst p = fields["policy"]["mapValue"]["fields"];
  AccessPolicy next{};
  String name;
  const bool has = !p.isNull();
  if (has) {
    next.minHoursBetween = fv::getNumber(p, "minHoursBetween", 0);
    next.maxPerDay = (int)fv::getNumber(p, "maxPerDay", NO_LIMIT);
    next.maxDays = (int)fv::getNumber(p, "maxDays", NO_LIMIT);
    next.startsAt = fv::getTimestamp(p, "startsAt");
    name = p["medicine"]["mapValue"]["fields"]["name"]["stringValue"] | "the medicine";
    returnMinutes = (int)fv::getNumber(p, "returnMinutes", 1);
  }
  const bool changed = has != hasPolicy || name != medicineName || next.minHoursBetween != policy.minHoursBetween ||
                       next.maxPerDay != policy.maxPerDay || next.maxDays != policy.maxDays ||
                       next.startsAt != policy.startsAt;
  hasPolicy = has;
  policy = next;
  medicineName = name;
  if (changed) printPolicy();
}

// After a restart, reload the recent doses the box reported before.
void restoreGrants(JsonVariantConst fields) {
  JsonArrayConst values = fields["status"]["mapValue"]["fields"]["recentGrants"]["arrayValue"]["values"];
  grantCount = 0;
  for (JsonVariantConst v : values) {
    const int64_t t = fv::parseTimestamp(v["timestampValue"] | (const char *)nullptr);
    if (t && grantCount < MAX_GRANTS) grants[grantCount++] = t;
  }
  std::sort(grants, grants + grantCount);
  if (grantCount) Serial.printf("Restored %u recent dose(s).\n", (unsigned)grantCount);
}

// Check the box's document for changes from the app.
void sync() {
  lastPollAt = millis();
  JsonDocument doc;
  const int status = cloud::getDocument(boxPath(), doc);

  if (status == 404) {  // not linked to anyone
    if (linked) Serial.println("\nThis box was unlinked in the app.");
    linked = false;
    hasPolicy = false;
    grantCount = 0;  // a new owner starts with no doses
    led = Led::WaitingToLink;
    if (!pairingCode.length()) showPairingCode();
    return;
  }
  if (status != 200) return;  // the error is already printed; try again next time

  JsonVariantConst fields = doc["fields"];
  const String commandId = fields["command"]["mapValue"]["fields"]["id"]["stringValue"] | "";
  const String name = fv::getString(fields, "name");

  if (!linked) {
    linked = true;
    led = Led::Linked;
    boxName = name;
    pairingCode = "";
    prefs.remove("code");
    Serial.printf("\n  Connected to the app! Linked as \"%s\".\n\n", name.c_str());
    // Handle an unlock sent while the box was off, but not one from before it was linked.
    const String handled = fields["status"]["mapValue"]["fields"]["lastCommandId"]["stringValue"] | "";
    lastCommandId = fields["status"].isNull() ? commandId : handled;
    if (!restored) restoreGrants(fields);
    restored = true;
    readPolicy(fields);
    reportStatus();
  }

  if (name != boxName) {
    Serial.printf("Renamed in the app to \"%s\".\n", name.c_str());
    boxName = name;
  }

  readPolicy(fields);
  readNotifyTokens(fields);

  if (commandId.length() && commandId != lastCommandId) {
    lastCommandId = commandId;
    Serial.println("Emergency unlock from the app.");
    unlock();
    logEvent("emergency_unlock");
    reportStatus();  // also tells the app the request was handled
  }
}

// --- Access ----------------------------------------------------------------

void moveBolt(bool open) { lockServo.write(open ? SERVO_UNLOCKED_DEG : SERVO_LOCKED_DEG); }

void unlock() {
  unlocked = true;
  unlockedAt = millis();
  lidOpenedSinceUnlock = false;
  moveBolt(true);
  Serial.printf("Unlocked. Press the button again to lock (it locks itself in %u s if the lid isn't opened).\n",
                (unsigned)(UNLOCK_WINDOW_MS / 1000));
}

void lockBox() {
  unlocked = false;
  moveBolt(false);
  reportStatus();
}

// The lid was never opened, so the bottle is still inside: lock again.
void lockAgain() {
  Serial.println("Lid wasn't opened in time. Locked again.");
  lockBox();
}

// The button was pressed while the box is open: lock, if the bottle is back.
void tryLock() {
  const int bottle = bottleFromDistance(readDistance());
  if (bottle == 0) {
    flickerUntil = millis() + 2000;
    Serial.println("Not locking: the bottle isn't in the box. Put it back, then press the button.");
    logEvent("lock_refused", "no_bottle");
    return;
  }
  if (bottle < 0) Serial.println("(Bottle sensor not calibrated, so locking without checking for the bottle.)");
  Serial.println("Locked.");
  logEvent("box_locked");
  lockBox();
}

// --- Bottle ------------------------------------------------------------------

// One distance reading in cm, or -1 if no echo came back (nothing in range).
float readDistanceOnce() {
  digitalWrite(PIN_US_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_US_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_US_TRIG, LOW);
  const unsigned long us = pulseIn(PIN_US_ECHO, HIGH, 25000);  // 25 ms is about 4 m
  return us ? us / 58.0f : -1;
}

// The middle of 5 readings, which ignores the odd stray echo.
float readDistance() {
  float r[5];
  for (float &v : r) {
    v = readDistanceOnce();
    delay(30);  // let the last echo die away
  }
  std::sort(r, r + 5);
  return r[2];
}

int bottleFromDistance(float cm) {
  if (emptyCm <= 0) return -1;
  if (cm < 0) return 0;  // no echo: nothing in the way
  const float margin = std::max(BOTTLE_MARGIN_CM, emptyCm * BOTTLE_MARGIN_FRACTION);
  return cm < emptyCm - margin ? 1 : 0;
}

void calibrateBottle() {
  Serial.println("Calibrating. The box must be EMPTY, with the lid closed if you can.");
  float total = 0;
  int good = 0;
  for (int i = 0; i < 5; i++) {
    const float cm = readDistance();
    if (cm > 0) {
      total += cm;
      good++;
    }
  }
  if (good < 3) {
    Serial.println("No steady echo. Check the wiring (Trig D26, Echo through the resistors to D25),");
    Serial.println("and point the sensor at a flat wall at least 3 cm away.");
    return;
  }
  emptyCm = total / good;
  prefs.putFloat("emptyCm", emptyCm);
  const float margin = std::max(BOTTLE_MARGIN_CM, emptyCm * BOTTLE_MARGIN_FRACTION);
  Serial.printf("Empty box: far wall at %.1f cm. Anything closer than %.1f cm counts as the bottle.\n", emptyCm,
                emptyCm - margin);
  bottleState = bottleCandidate = 0;
  bottleRepeats = 0;
  if (linked) reportStatus();
}

void showDistance() {
  Serial.println("Distance for 10 seconds:");
  const uint32_t start = millis();
  while (millis() - start < 10000) {
    const float cm = readDistance();
    const int b = bottleFromDistance(cm);
    if (cm < 0) Serial.print("  no echo");
    else Serial.printf("  %.1f cm", cm);
    Serial.println(b < 0 ? "   (not calibrated: type c with the box empty)" : b ? "   bottle" : "   empty");
    delay(300);
  }
}

void onBottleChanged(bool present) {
  Serial.println(present ? "Bottle put back." : "Bottle taken out.");
  if (present) {
    overdueSent = false;
  } else {
    bottleOutSince = millis();
    overdueSent = false;
  }
  if (linked) {
    logEvent(present ? "bottle_returned" : "bottle_removed");
    reportStatus();
  }
}

void checkBottle() {
  if (millis() - lastBottleCheckAt < BOTTLE_CHECK_MS) return;
  lastBottleCheckAt = millis();
  const int b = bottleFromDistance(readDistance());
  if (b < 0) return;  // not calibrated

  // A new state only counts after 3 readings in a row agree.
  if (b != bottleCandidate) {
    bottleCandidate = b;
    bottleRepeats = 1;
  } else if (bottleRepeats < 3) {
    bottleRepeats++;
  }
  if (bottleRepeats == 3 && b != bottleState) {
    const bool first = bottleState < 0;
    bottleState = b;
    if (first) {
      Serial.printf("Bottle is %s.\n", b ? "in place" : "not in the box");
      if (linked) reportStatus();
    } else {
      onBottleChanged(b == 1);
    }
  }

  // Taken out and not put back in time?
  if (bottleState == 0 && !overdueSent && bottleOutSince &&
      millis() - bottleOutSince >= (uint32_t)returnMinutes * 60000UL) {
    overdueSent = true;
    Serial.printf("ALERT: the bottle hasn't been put back for %d minute%s.\n", returnMinutes, returnMinutes == 1 ? "" : "s");
    if (linked) {
      logEvent("return_overdue");
      alertParent(String("The bottle hasn't been put back for ") + returnMinutes +
                  (returnMinutes == 1 ? " minute." : " minutes."));
    }
  }
}

// --- Lid ---------------------------------------------------------------------

bool readLidOpen() { return digitalRead(PIN_REED) == HIGH; }  // magnet away = switch open = HIGH

void onLidOpened() {
  lidOpen = true;
  if (unlocked) {
    lidOpenedSinceUnlock = true;
    Serial.println("Lid opened.");
    logEvent("lid_opened");
  } else {
    lidForced = true;
    Serial.println("ALERT: lid opened while locked!");
    logEvent("unauthorized_open");
    alertParent("The box was opened while it was locked.");
  }
  reportStatus();
}

void onLidClosed() {
  lidOpen = false;
  lidForced = false;
  Serial.println(unlocked ? "Lid closed. Press the button to lock." : "Lid closed.");
  logEvent("lid_closed");
  reportStatus();
}

// The switch can flicker for a few milliseconds as the magnet passes, so a
// change only counts once the reading has been steady for 100 ms.
void checkLid() {
  const bool reading = readLidOpen();
  if (reading != lidReading) {
    lidReading = reading;
    lidChangedAt = millis();
    return;
  }
  if (reading == lidOpen || millis() - lidChangedAt < 100) return;
  if (!linked) {
    lidOpen = reading;
    Serial.println(reading ? "Lid opened (not linked yet, not logged)." : "Lid closed (not linked yet, not logged).");
    return;
  }
  if (reading) onLidOpened();
  else onLidClosed();
}

void handleButton() {
  Serial.println("Button pressed.");
  if (!linked) {
    Serial.println("Not linked to the app yet, so the box can't check a schedule.");
    flickerUntil = millis() + 1500;
    return;
  }
  if (unlocked) {
    tryLock();
    return;
  }
  if (lidOpen) {
    Serial.println("The lid is open while locked. Close it first.");
    flickerUntil = millis() + 2000;
    return;
  }

  const int64_t now = nowMs();
  const AccessDecision d = checkAccess(hasPolicy ? &policy : nullptr, grants, grantCount, now);

  if (d.allowed) {
    if (grantCount == MAX_GRANTS) {  // forget the oldest dose
      memmove(grants, grants + 1, (MAX_GRANTS - 1) * sizeof grants[0]);
      grantCount--;
    }
    grants[grantCount++] = now;
    Serial.println("Allowed.");
    unlock();
    logEvent("access_granted");
    reportStatus();
    return;
  }

  flickerUntil = millis() + 2000;
  Serial.printf("Denied: %s. ", denyReasonName(d.reason));
  if (d.reason == DenyReason::NoPolicy) printPolicy();
  else if (d.nextAllowedAt == NEVER) Serial.println("No more doses on this schedule.");
  else Serial.printf("Next dose in %s.\n", formatWait(d.nextAllowedAt - now).c_str());
  logEvent("access_denied", denyReasonName(d.reason), d.nextAllowedAt);
}

// --- Screen ----------------------------------------------------------------

// What the screen should show right now. Cheap to call often: it only redraws
// when something changed (the next-dose countdown changes once a minute).
void updateDisplay() {
  Screen s;
  if (!linked) {
    if (pairingCode.length()) {
      s.headline = pairingCode;
      s.line1 = "To link this box, open";
      s.line2 = "the app, tap Link a box";
      s.line3 = "and enter this code.";
    } else {
      s.headline = "Starting";
      s.line1 = "Connecting to SafeDose...";
    }
    s.footer = WiFi.isConnected() ? "Online" : "Wi-Fi disconnected";
    displayShow(s);
    return;
  }

  if (lidForced) {
    s.headline = "ALERT";
    s.tone = Tone::Danger;
    s.line2 = "Opened while locked";
  } else if (bottleState == 0 && overdueSent) {
    s.headline = "RETURN BOTTLE";
    s.tone = Tone::Danger;
    s.line2 = "Put the bottle back";
  } else if (lidOpen) {
    s.headline = "LID OPEN";
    s.tone = Tone::Caution;
  } else if (unlocked) {
    s.headline = "UNLOCKED";
    s.tone = Tone::Caution;
  } else {
    s.headline = "LOCKED";
    s.tone = Tone::Good;
  }

  s.line1 = hasPolicy ? medicineName : "No medicine set up";
  if (!s.line2.length()) {
    if (unlocked) {
      s.line2 = "Press again to lock";
    } else if (!hasPolicy) {
      s.line2 = "Set it up in the app";
    } else {
      const int64_t now = nowMs();
      const AccessDecision d = checkAccess(&policy, grants, grantCount, now);
      if (d.allowed) s.line2 = "Dose available now";
      else if (d.reason == DenyReason::CourseOver) s.line2 = "Days of use are over";
      else if (d.nextAllowedAt == NEVER) s.line2 = "No more doses";
      else s.line2 = "Next dose in " + formatWait(d.nextAllowedAt - now);
    }
  }
  if (bottleState >= 0) s.line3 = bottleState ? "Bottle in place" : "Bottle taken out";
  s.footer = boxName + (WiFi.isConnected() ? " - online" : " - offline");
  displayShow(s);
}

// --- Serial commands -------------------------------------------------------

void printStatus() {
  Serial.printf("Wi-Fi: %s\n", WiFi.isConnected() ? WiFi.localIP().toString().c_str() : "not connected");
  Serial.printf("Box ID: %s\n", cloud::boxId().c_str());
  if (!linked) {
    Serial.printf("Not linked. Pairing code: %s\n", pairingCode.length() ? pairingCode.c_str() : "(none yet)");
    return;
  }
  Serial.printf("Linked as \"%s\". %s. Lid %s.\n", boxName.c_str(), unlocked ? "Unlocked" : "Locked",
                lidOpen ? "open" : "closed");
  printPolicy();
  Serial.printf("Bottle: %s\n", bottleState < 0 ? "unknown (calibrate with c)" : bottleState ? "in place" : "taken out");
  Serial.printf("Recent doses: %u\n", (unsigned)grantCount);
  if (grantCount) Serial.printf("Last dose %s ago\n", formatWait(nowMs() - grants[grantCount - 1]).c_str());
}

// Show what the button and lid pins read, to check the wiring.
void checkPins() {
  Serial.printf("Checking the button (GPIO %d) and lid (GPIO %d) for 10 seconds.\n", PIN_BUTTON, PIN_REED);
  Serial.println("Press the button, and move the magnet to and from the switch.");
  int lastButton = -1, lastLid = -1;
  const uint32_t start = millis();
  while (millis() - start < 10000) {
    const int button = digitalRead(PIN_BUTTON);
    const int lid = digitalRead(PIN_REED);
    if (button != lastButton) Serial.println(button == LOW ? "  button: pressed" : "  button: released");
    if (lid != lastLid) Serial.println(lid == LOW ? "  lid: closed (magnet near)" : "  lid: open (magnet away)");
    lastButton = button;
    lastLid = lid;
    delay(20);
  }
  buttonPressed = false;  // don't treat the test presses as requests
  Serial.println("Done.");
}

void handleSerial() {
  while (Serial.available()) {
    switch (Serial.read()) {
      case 'b': handleButton(); break;
      case 's': printStatus(); break;
      case 'p': checkPins(); break;
      case 'd': showDistance(); break;
      case 'c': calibrateBottle(); break;
      case 'u':
        Serial.printf("Servo test: moving to unlocked (%d degrees).\n", SERVO_UNLOCKED_DEG);
        moveBolt(true);
        break;
      case 'l':
        Serial.printf("Servo test: moving to locked (%d degrees).\n", SERVO_LOCKED_DEG);
        moveBolt(false);
        break;
      case 'a': {
        const long deg = Serial.parseInt();  // waits up to 1 s for the number
        if (deg < 0 || deg > 180) {
          Serial.println("Angle must be 0 to 180.");
        } else {
          Serial.printf("Servo test: moving to %ld degrees.\n", deg);
          lockServo.write(deg);
        }
        break;
      }
      case 'r':
        Serial.println("Forgetting this box. It will restart as a new, unlinked box.");
        deletePairingCodes();
        cloud::forgetIdentity();
        prefs.clear();
        delay(500);
        ESP.restart();
        break;
      case 'h': case '?':
        Serial.println("Commands: b = press the button, s = status, p = check button and lid wiring,");
        Serial.println("          d = show distance, c = calibrate bottle sensor (box empty),");
        Serial.println("          u / l = move the servo to unlocked / locked, r = forget this box");
        break;
      default: break;  // ignore newlines and anything else
    }
  }
}

// --- Arduino entry points ------------------------------------------------

void setup() {
  Serial.begin(115200);
  pinMode(PIN_STATUS_LED, OUTPUT);
  xTaskCreate(ledTask, "led", 2048, nullptr, 1, nullptr);
  displayBegin();
  {
    Screen screen;
    screen.headline = "Starting";
    displayShow(screen);
  }
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_REED, INPUT_PULLUP);
  lockServo.setPeriodHertz(50);
  lockServo.attach(PIN_SERVO, 500, 2400);
  moveBolt(false);  // start locked
  pinMode(PIN_US_TRIG, OUTPUT);
  pinMode(PIN_US_ECHO, INPUT);
  lidOpen = lidReading = readLidOpen();
  attachInterrupt(digitalPinToInterrupt(PIN_BUTTON), onButtonChange, CHANGE);
  prefs.begin("box", false);
  emptyCm = prefs.getFloat("emptyCm", 0);
  pause(300);
  Serial.println("\n\nSafeDose box starting");

  connectWiFi();

  Serial.print("Setting the clock...");
  while (!syncClock()) Serial.print('.');
  Serial.println(" done");

  Serial.print("Signing in to Firebase...");
  while (!cloud::begin()) {
    Serial.println(" failed. Retrying in 5 seconds.");
    pause(5000);
  }
  Serial.printf(" done\nBox ID: %s\n", cloud::boxId().c_str());
  Serial.printf("Lid is %s.\n", lidOpen ? "open" : "closed");
  if (emptyCm > 0) Serial.printf("Bottle sensor calibrated: far wall at %.1f cm.\n", emptyCm);
  else Serial.println("Bottle sensor not calibrated yet. With the box empty, type c.");

  sync();
}

void loop() {
  handleSerial();
  if (buttonPressed) {
    buttonPressed = false;
    handleButton();
  }
  checkLid();
  checkBottle();
  if (unlocked && !lidOpenedSinceUnlock && millis() - unlockedAt >= UNLOCK_WINDOW_MS) lockAgain();
  if (!WiFi.isConnected()) connectWiFi();
  if (millis() - lastPollAt >= POLL_MS) sync();
  if (linked && millis() - lastHeartbeatAt >= HEARTBEAT_MS) reportStatus();
  static uint32_t lastScreenRefresh = 0;
  if (millis() - lastScreenRefresh >= 60000) {
    lastScreenRefresh = millis();
    displayRefresh();
  }
  updateDisplay();
  delay(10);
}
