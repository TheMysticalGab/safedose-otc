// SafeDose OTC - ESP32 firmware
//
// Board:     ESP-WROOM-32 (Arduino core for ESP32)
// Libraries: ESP32Servo (install via Arduino Library Manager)
//
// Current scope: push-button access requests, servo lock, lid reed switch,
// and unauthorized-opening detection. Bottle sensing, Wi-Fi/Firebase sync,
// and the TFT display will be added later.
//
// PROTOTYPE ONLY: test with empty bottles or simulated medication.
// The dose interval below is a placeholder. Real access rules must come from
// the parent-verified medication label via the mobile app.

#include <ESP32Servo.h>

// --- Pin assignments (adjust to your wiring) -----------------------------
constexpr int PIN_SERVO  = 13;  // MG90S signal
constexpr int PIN_BUTTON = 14;  // Push button to GND (uses internal pull-up)
constexpr int PIN_REED   = 27;  // Reed switch to GND: LOW = lid closed

// --- Servo positions (tune on the real mechanism) ------------------------
constexpr int SERVO_LOCKED_DEG   = 0;
constexpr int SERVO_UNLOCKED_DEG = 90;

// --- Timing --------------------------------------------------------------
// Placeholder minimum time between authorized openings. Will be replaced by
// the schedule sent from the app.
constexpr unsigned long DOSE_INTERVAL_MS = 8UL * 60UL * 60UL * 1000UL;
// How long the box stays unlocked waiting for the lid to be opened.
constexpr unsigned long UNLOCK_WINDOW_MS = 30UL * 1000UL;
constexpr unsigned long DEBOUNCE_MS      = 50;

// --- State ---------------------------------------------------------------
enum class BoxState { Locked, Unlocked, LidOpen };

Servo lockServo;
BoxState state = BoxState::Locked;

bool hasDosed = false;
unsigned long lastDoseMs = 0;
unsigned long unlockedAtMs = 0;

// Button debounce
int lastButtonReading = HIGH;
int buttonState = HIGH;
unsigned long lastDebounceMs = 0;

// --- Helpers -------------------------------------------------------------
bool lidClosed() {
  return digitalRead(PIN_REED) == LOW;
}

void lock() {
  lockServo.write(SERVO_LOCKED_DEG);
  state = BoxState::Locked;
  Serial.println("[lock] Box locked");
}

void unlock() {
  lockServo.write(SERVO_UNLOCKED_DEG);
  state = BoxState::Unlocked;
  unlockedAtMs = millis();
  Serial.println("[lock] Box unlocked");
}

// Unsigned subtraction keeps this correct when millis() rolls over (~49 days).
bool accessAllowed(unsigned long now) {
  return !hasDosed || (now - lastDoseMs) >= DOSE_INTERVAL_MS;
}

// Returns true once per debounced button press.
bool buttonPressed() {
  const int reading = digitalRead(PIN_BUTTON);
  if (reading != lastButtonReading) {
    lastDebounceMs = millis();
  }
  lastButtonReading = reading;

  if ((millis() - lastDebounceMs) > DEBOUNCE_MS && reading != buttonState) {
    buttonState = reading;
    if (buttonState == LOW) {
      return true;
    }
  }
  return false;
}

void handleAccessRequest() {
  const unsigned long now = millis();
  if (state != BoxState::Locked) {
    return;
  }
  if (accessAllowed(now)) {
    Serial.println("[access] Request approved");
    unlock();
  } else {
    const unsigned long waitMin = (DOSE_INTERVAL_MS - (now - lastDoseMs)) / 60000UL;
    Serial.printf("[access] Request denied, %lu min remaining\n", waitMin);
  }
}

// --- Arduino entry points ------------------------------------------------
void setup() {
  Serial.begin(115200);

  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_REED, INPUT_PULLUP);

  lockServo.setPeriodHertz(50);
  lockServo.attach(PIN_SERVO, 500, 2400);
  lock();

  Serial.println("SafeDose OTC firmware started");
}

void loop() {
  const unsigned long now = millis();

  if (buttonPressed()) {
    handleAccessRequest();
  }

  switch (state) {
    case BoxState::Locked:
      if (!lidClosed()) {
        // Lid opened while the lock should be engaged.
        Serial.println("[alert] Unauthorized lid opening detected");
        // TODO: log event and notify parent via backend.
        state = BoxState::LidOpen;
      }
      break;

    case BoxState::Unlocked:
      if (!lidClosed()) {
        hasDosed = true;
        lastDoseMs = now;
        state = BoxState::LidOpen;
        Serial.println("[access] Lid opened, dose recorded");
      } else if (now - unlockedAtMs >= UNLOCK_WINDOW_MS) {
        Serial.println("[access] Unlock window expired");
        lock();
      }
      break;

    case BoxState::LidOpen:
      if (lidClosed()) {
        // TODO: confirm bottle returned before relocking.
        lock();
      }
      break;
  }
}
