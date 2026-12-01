// Talks to Firebase over HTTPS: signs the box in, and reads and writes
// Firestore documents through its REST API.
//
// The box signs in anonymously. Firebase gives it a permanent user ID, which
// is the box's ID (devices/{id} in Firestore). The sign-in is saved in flash,
// so the box keeps the same ID, and stays linked, after a restart.

#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <vector>

namespace cloud {

// Sign in, reusing the saved identity if there is one. Returns false on failure.
bool begin();

// The box's ID.
const String &boxId();

// Erase the saved identity. After a restart the box is a new, unlinked box.
void forgetIdentity();

// Firestore. Paths are inside the database, e.g. "devices/abc123".
// Each returns the HTTP status: 200 = OK, 404 = no such document,
// 403 = not allowed by the rules, below 0 = no connection.
// `body` is a Firestore document: {"fields": {...}}.
int getDocument(const String &path, JsonDocument &out);
int createDocument(const String &path, const JsonDocument &body);  // fails if it exists
int updateFields(const String &path, const char *field, const JsonDocument &body);  // changes one top-level field
int addDocument(const String &collection, const JsonDocument &body);
int deleteDocument(const String &path);

// Send a push notification to phones running the app, through Expo's push
// service. `tokens` are Expo push tokens. Returns the HTTP status.
int sendPush(const std::vector<String> &tokens, const String &title, const String &body);

}  // namespace cloud

// Current time in milliseconds since 1970. Valid once the clock is set.
int64_t nowMs();

// Set the clock from the internet. Firestore needs real timestamps.
bool syncClock();

// Firestore value helpers. `fields` is the {"...": {"stringValue": ...}} object.
namespace fv {
void setString(JsonObject fields, const char *key, const String &value);
void setTimestamp(JsonObject fields, const char *key, int64_t ms);
String formatTimestamp(int64_t ms);
void setNull(JsonObject fields, const char *key);
String getString(JsonVariantConst fields, const char *key);
// A number, or `fallback` if the field is missing or null.
double getNumber(JsonVariantConst fields, const char *key, double fallback);
// A timestamp in ms since 1970, or 0 if missing.
int64_t getTimestamp(JsonVariantConst fields, const char *key);
int64_t parseTimestamp(const char *text);
}  // namespace fv
