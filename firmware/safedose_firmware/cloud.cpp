#include "cloud.h"

#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFiClientSecure.h>
#include <sys/time.h>
#include <time.h>

#include "config.h"
#include "google_roots.h"

namespace {

const String FIRESTORE = String("https://firestore.googleapis.com/v1/projects/") + FIREBASE_PROJECT_ID +
                         "/databases/(default)/documents/";
const String SIGN_UP = String("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=") + FIREBASE_API_KEY;
const String REFRESH = String("https://securetoken.googleapis.com/v1/token?key=") + FIREBASE_API_KEY;

WiFiClientSecure tls;
Preferences prefs;

String uid;
String refreshToken;
String idToken;
uint32_t idTokenExpiresAt = 0;  // millis()

// One HTTPS request. Fills `out` with the JSON reply when there is one.
int request(const char *method, const String &url, const String &body, const char *contentType, bool signedIn,
            JsonDocument *out) {
  HTTPClient http;
  if (!http.begin(tls, url)) return -1;
  http.setTimeout(10000);
  if (signedIn) http.addHeader("Authorization", "Bearer " + idToken);
  if (body.length()) http.addHeader("Content-Type", contentType);

  const int status = http.sendRequest(method, body);
  if (status > 0) {
    const String reply = http.getString();
    if (out) {
      out->clear();
      deserializeJson(*out, reply);
    }
    if (status >= 400 && status != 404) {
      Serial.printf("[cloud] %s %s -> %d %s\n", method, url.substring(0, url.indexOf('?')).c_str(), status,
                    reply.substring(0, 300).c_str());
    }
  } else {
    Serial.printf("[cloud] %s failed: %s\n", method, http.errorToString(status).c_str());
  }
  http.end();
  return status;
}

void saveIdentity() {
  prefs.putString("uid", uid);
  prefs.putString("refresh", refreshToken);
}

bool signUp() {
  JsonDocument reply;
  const int status = request("POST", SIGN_UP, "{\"returnSecureToken\":true}", "application/json", false, &reply);
  if (status != 200) return false;
  uid = reply["localId"].as<String>();
  idToken = reply["idToken"].as<String>();
  refreshToken = reply["refreshToken"].as<String>();
  idTokenExpiresAt = millis() + reply["expiresIn"].as<String>().toInt() * 1000UL;
  saveIdentity();
  Serial.println("[cloud] Signed in as a new box");
  return true;
}

bool refresh() {
  JsonDocument reply;
  const int status = request("POST", REFRESH, "grant_type=refresh_token&refresh_token=" + refreshToken,
                             "application/x-www-form-urlencoded", false, &reply);
  if (status == 400) {
    // The saved identity was deleted or revoked: start again as a new box.
    Serial.println("[cloud] Saved sign-in no longer works. Signing in as a new box.");
    return signUp();
  }
  if (status != 200) return false;
  uid = reply["user_id"].as<String>();
  idToken = reply["id_token"].as<String>();
  refreshToken = reply["refresh_token"].as<String>();
  idTokenExpiresAt = millis() + reply["expires_in"].as<String>().toInt() * 1000UL;
  saveIdentity();
  return true;
}

// Sign-in tokens last an hour. Renew five minutes early.
bool ensureSignedIn() {
  if (idToken.length() && (int32_t)(idTokenExpiresAt - millis()) > 5 * 60 * 1000) return true;
  return refreshToken.length() ? refresh() : signUp();
}

int firestore(const char *method, const String &pathAndQuery, const JsonDocument *body, JsonDocument *out) {
  if (!ensureSignedIn()) return -1;
  String json;
  if (body) serializeJson(*body, json);
  return request(method, FIRESTORE + pathAndQuery, json, "application/json", true, out);
}

}  // namespace

namespace cloud {

bool begin() {
  tls.setCACert(GOOGLE_ROOT_CERTS);
  prefs.begin("safedose", false);
  uid = prefs.getString("uid", "");
  refreshToken = prefs.getString("refresh", "");
  return ensureSignedIn();
}

const String &boxId() { return uid; }

void forgetIdentity() {
  prefs.clear();
  uid = refreshToken = idToken = "";
}

int getDocument(const String &path, JsonDocument &out) { return firestore("GET", path, nullptr, &out); }

int createDocument(const String &path, const JsonDocument &body) {
  return firestore("PATCH", path + "?currentDocument.exists=false", &body, nullptr);
}

int updateFields(const String &path, const char *field, const JsonDocument &body) {
  return firestore("PATCH", path + "?currentDocument.exists=true&updateMask.fieldPaths=" + field, &body, nullptr);
}

int addDocument(const String &collection, const JsonDocument &body) {
  return firestore("POST", collection, &body, nullptr);
}

int deleteDocument(const String &path) { return firestore("DELETE", path, nullptr, nullptr); }

int sendPush(const std::vector<String> &tokens, const String &title, const String &body) {
  if (tokens.empty()) return 0;
  JsonDocument messages;
  for (const String &token : tokens) {
    JsonObject m = messages.add<JsonObject>();
    m["to"] = token;
    m["title"] = title;
    m["body"] = body;
    m["sound"] = "default";
    m["priority"] = "high";
  }
  String json;
  serializeJson(messages, json);
  // exp.host's certificate also chains to GTS Root R1, already in GOOGLE_ROOT_CERTS.
  return request("POST", "https://exp.host/--/api/v2/push/send", json, "application/json", false, nullptr);
}

}  // namespace cloud

int64_t nowMs() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  return (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000;
}

bool syncClock() {
  configTime(0, 0, "time.google.com", "pool.ntp.org");
  for (int i = 0; i < 40; i++) {
    if (time(nullptr) > 1700000000) return true;  // later than 2023: the clock is set
    delay(250);
  }
  return false;
}

namespace fv {

void setString(JsonObject fields, const char *key, const String &value) { fields[key]["stringValue"] = value; }

void setNull(JsonObject fields, const char *key) { fields[key]["nullValue"] = nullptr; }

// Firestore timestamps are text like "2026-11-28T23:05:00.123Z" (always UTC).
String formatTimestamp(int64_t ms) {
  const time_t secs = ms / 1000;
  struct tm t;
  gmtime_r(&secs, &t);
  char buf[32];
  const size_t n = strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%S", &t);
  snprintf(buf + n, sizeof buf - n, ".%03dZ", (int)(ms % 1000));
  return buf;
}

void setTimestamp(JsonObject fields, const char *key, int64_t ms) { fields[key]["timestampValue"] = formatTimestamp(ms); }

String getString(JsonVariantConst fields, const char *key) { return fields[key]["stringValue"] | ""; }

double getNumber(JsonVariantConst fields, const char *key, double fallback) {
  JsonVariantConst v = fields[key];
  if (v["integerValue"].is<const char *>()) return atoll(v["integerValue"].as<const char *>());  // sent as text
  if (!v["doubleValue"].isNull()) return v["doubleValue"].as<double>();
  return fallback;
}

// Days since 1970-01-01 for a calendar date (Howard Hinnant's algorithm).
static int64_t daysFromCivil(int y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return (int64_t)era * 146097 + (int64_t)doe - 719468;
}

// "2026-11-28T23:05:00Z" or "2026-11-28T23:05:00.123456Z" (always UTC).
int64_t parseTimestamp(const char *text) {
  int y, mo, d, h, mi, s;
  if (!text || sscanf(text, "%d-%d-%dT%d:%d:%d", &y, &mo, &d, &h, &mi, &s) != 6) return 0;
  int ms = 0;
  if (const char *dot = strchr(text, '.')) {
    for (int i = 1, scale = 100; i <= 3 && dot[i] >= '0' && dot[i] <= '9'; i++, scale /= 10) ms += (dot[i] - '0') * scale;
  }
  return ((daysFromCivil(y, mo, d) * 24 + h) * 60 + mi) * 60000LL + s * 1000LL + ms;
}

int64_t getTimestamp(JsonVariantConst fields, const char *key) {
  return parseTimestamp(fields[key]["timestampValue"] | (const char *)nullptr);
}

}  // namespace fv
