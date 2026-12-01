// The box's screen: what it shows, and drawing it.

#pragma once
#include <Arduino.h>

enum class Tone { Neutral, Good, Caution, Danger };

// One screenful. Empty lines are left blank.
struct Screen {
  String headline;  // big text, e.g. "LOCKED" or a pairing code
  Tone tone = Tone::Neutral;
  String line1, line2, line3;  // smaller lines below
  String footer;               // small text at the bottom
};

void displayBegin();

// Show a screen. Does nothing if it's the same as what's already shown, so it
// can be called every time round the loop.
void displayShow(const Screen &screen);

// Wake the screen and redraw everything. If the screen lost power for a
// moment and reset itself (a blank white screen), this brings it back.
// Call it about once a minute.
void displayRefresh();
