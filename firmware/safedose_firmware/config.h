// Settings for the SafeDose box. Wi-Fi details go in secrets.h.

#pragma once
#include <stdint.h>

// Firebase project (the same one the app uses). These identify the project;
// they aren't secret. backend/firestore.rules protects the data.
#define FIREBASE_API_KEY "AIzaSyB6KsL_a2tMxCV7sE68In5lWfKbgIhIcPQ"
#define FIREBASE_PROJECT_ID "safedose-otc"

// Pins (see docs/design/wiring.md).
constexpr int PIN_STATUS_LED = 2;  // built-in LED on most ESP32 DevKit boards
constexpr int PIN_BUTTON = 14;     // push button to GND
constexpr int PIN_SERVO = 13;      // MG90S signal (orange); power comes from the separate 5 V supply
constexpr int PIN_REED = 27;       // reed switch (COM to GND, NC here on our kit): LOW = lid closed
constexpr int PIN_US_TRIG = 26;    // ultrasonic sensor Trig
constexpr int PIN_US_ECHO = 25;    // ultrasonic sensor Echo, through the 1k/2k divider

// Screen (3.2" ILI9341). It also uses the ESP32's main SPI pins:
// SCK = 18, SDI (MOSI) = 23, SDO (MISO) = 19.
constexpr int PIN_TFT_CS = 5;
constexpr int PIN_TFT_DC = 16;
constexpr int PIN_TFT_RST = 17;

// The bottle counts as present when something is at least this much closer
// than the empty box's far wall (whichever is larger).
constexpr float BOTTLE_MARGIN_CM = 2.0;
constexpr float BOTTLE_MARGIN_FRACTION = 0.10;
constexpr uint32_t BOTTLE_CHECK_MS = 1000;

// Servo angles for the bolt. Adjust these to fit the lock: use the u and l
// commands in the Serial Monitor to try them.
constexpr int SERVO_LOCKED_DEG = 0;
constexpr int SERVO_UNLOCKED_DEG = 115;

// How long the box stays unlocked after an allowed request.
constexpr uint32_t UNLOCK_WINDOW_MS = 30000;

// How many recent doses the box remembers (enough for any daily limit).
constexpr int MAX_GRANTS = 20;

// How often the box checks Firestore for changes from the app. Each check is
// one read; Firebase's free plan allows 50,000 a day (5 s = about 17,000).
constexpr uint32_t POLL_MS = 5000;

// How often the box reports that it's online. The app shows "Offline" after 3 minutes.
constexpr uint32_t HEARTBEAT_MS = 60000;
