#include "display.h"

#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>

#include "config.h"

namespace {

Adafruit_ILI9341 tft(PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);
Screen shown;
bool drawn = false;

constexpr uint16_t rgb(uint8_t r, uint8_t g, uint8_t b) {
  return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
}

// The app's colours.
constexpr uint16_t BACKGROUND = rgb(0xF3, 0xF5, 0xF7);
constexpr uint16_t TEXT = rgb(0x16, 0x20, 0x2A);
constexpr uint16_t MUTED = rgb(0x5B, 0x68, 0x75);
constexpr uint16_t PRIMARY = rgb(0x0E, 0x6E, 0x78);
constexpr uint16_t CAUTION = rgb(0xB0, 0x60, 0x00);
constexpr uint16_t DANGER = rgb(0xB4, 0x23, 0x18);
constexpr uint16_t WHITE = 0xFFFF;

constexpr int W = 320;  // landscape
constexpr int H = 240;

uint16_t toneColor(Tone t) {
  switch (t) {
    case Tone::Good: return PRIMARY;
    case Tone::Caution: return CAUTION;
    case Tone::Danger: return DANGER;
    default: return TEXT;
  }
}

bool same(const Screen &a, const Screen &b) {
  return a.headline == b.headline && a.tone == b.tone && a.line1 == b.line1 && a.line2 == b.line2 &&
         a.line3 == b.line3 && a.footer == b.footer;
}

// Text centred across the screen. Built-in font: each size step is 6 x 8 px.
void centered(const String &text, int y, uint8_t size, uint16_t color) {
  if (!text.length()) return;
  const int maxChars = W / (6 * size);
  const String t = text.length() > (unsigned)maxChars ? text.substring(0, maxChars - 1) + "." : text;
  tft.setTextSize(size);
  tft.setTextColor(color);
  tft.setCursor((W - (int)t.length() * 6 * size) / 2, y);
  tft.print(t);
}

}  // namespace

void displayBegin() {
  tft.begin();
  tft.setRotation(1);  // landscape, pins on the left
  tft.fillScreen(BACKGROUND);
  tft.setTextWrap(false);
}

void displayRefresh() {
  // Reading the screen's status back isn't reliable on these modules, so
  // instead resend the settings a reset would lose, without a hardware reset
  // (which would make the screen blink).
  tft.sendCommand(ILI9341_SLPOUT);  // wake from sleep
  delay(5);
  tft.sendCommand(ILI9341_DISPON);  // display on
  uint8_t pixelFormat = 0x55;       // 16 bits per pixel
  tft.sendCommand(ILI9341_PIXFMT, &pixelFormat, 1);
  tft.setRotation(1);
  drawn = false;  // the next displayShow redraws everything
}

void displayShow(const Screen &s) {
  if (drawn && same(s, shown)) return;
  shown = s;
  drawn = true;

  // Title bar
  tft.fillRect(0, 0, W, 36, PRIMARY);
  tft.setTextSize(2);
  tft.setTextColor(WHITE);
  tft.setCursor(10, 11);
  tft.print("SafeDose");

  // Headline in a coloured band
  const uint16_t color = toneColor(s.tone);
  tft.fillRect(0, 36, W, 74, s.tone == Tone::Neutral ? BACKGROUND : color);
  const uint16_t headText = s.tone == Tone::Neutral ? TEXT : WHITE;
  const uint8_t headSize = s.headline.length() <= 8 ? 5 : s.headline.length() <= 13 ? 3 : 2;
  centered(s.headline, 73 - 4 * headSize, headSize, headText);

  // Details
  tft.fillRect(0, 110, W, H - 110, BACKGROUND);
  centered(s.line1, 124, 2, TEXT);
  centered(s.line2, 154, 2, s.tone == Tone::Danger ? DANGER : TEXT);
  centered(s.line3, 184, 2, MUTED);
  centered(s.footer, 222, 1, MUTED);
}
