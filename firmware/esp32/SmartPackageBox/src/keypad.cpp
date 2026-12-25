#include "keypad.h"
#include "diagnostics.h"

// 4x4 keypad pin order matches docs/hardware-wiring.md and the validated bench sketch.
static const uint8_t ROW_PINS[SMARTBOX_KEYPAD_ROWS] = SMARTBOX_KEYPAD_ROW_PINS;
static const uint8_t COL_PINS[SMARTBOX_KEYPAD_COLS] = SMARTBOX_KEYPAD_COL_PINS;
static const char KEYMAP[SMARTBOX_KEYPAD_ROWS][SMARTBOX_KEYPAD_COLS] = {
  {'1','2','3','A'},
  {'4','5','6','B'},
  {'7','8','9','C'},
  {'*','0','#','D'}
};

void KeypadInput::begin() {
  for (uint8_t r = 0; r < SMARTBOX_KEYPAD_ROWS; r++) {
    pinMode(ROW_PINS[r], OUTPUT);
    digitalWrite(ROW_PINS[r], HIGH);
  }
  for (uint8_t c = 0; c < SMARTBOX_KEYPAD_COLS; c++) {
    pinMode(COL_PINS[c], INPUT_PULLUP);
  }
  clearBuffer();
  candidate_ = 0;
  candidateSinceMs_ = 0;
  debouncedKey_ = 0;
}

void KeypadInput::clearBuffer() {
  memset(buffer_, 0, sizeof(buffer_));
  bufferLen_ = 0;
  submitReady_ = false;
}

char KeypadInput::scanKey() {
  for (uint8_t r = 0; r < SMARTBOX_KEYPAD_ROWS; r++) {
    digitalWrite(ROW_PINS[r], LOW);
    delayMicroseconds(SMARTBOX_KEYPAD_SCAN_SETTLE_US);
    for (uint8_t c = 0; c < SMARTBOX_KEYPAD_COLS; c++) {
      if (digitalRead(COL_PINS[c]) == LOW) {
        digitalWrite(ROW_PINS[r], HIGH);
        return KEYMAP[r][c];
      }
    }
    digitalWrite(ROW_PINS[r], HIGH);
  }
  return 0;
}

void KeypadInput::pushDigit(char c, uint32_t nowMs) {
  if (bufferLen_ < SMARTBOX_OTP_LENGTH) {
    buffer_[bufferLen_++] = c;
    buffer_[bufferLen_] = 0;
    lastInputMs_ = nowMs;
    char msg[48];
    snprintf(msg, sizeof(msg), "digit accepted (len=%u, value redacted)", (unsigned)bufferLen_);
    Diagnostics::info("keypad", msg);
  }
}

void KeypadInput::tick(uint32_t nowMs) {
  // Scan every loop iteration; debounce by requiring a stable press/release instead
  // of skipping scans on a fixed 40 ms cadence (which drops short taps).
  const char key = scanKey();
  if (key != candidate_) {
    candidate_ = key;
    candidateSinceMs_ = nowMs;
    return;
  }
  if (nowMs - candidateSinceMs_ < SMARTBOX_KEYPAD_DEBOUNCE_MS) return;

  if (key == 0) {
    debouncedKey_ = 0; // stable release: next press of the same key is accepted
    return;
  }
  if (key == debouncedKey_) return; // held key: emit one event
  debouncedKey_ = key;
  lastInputMs_ = nowMs;

  if (key >= '0' && key <= '9') {
    pushDigit(key, nowMs);
    return;
  }
  if (key == '*') { // clear
    clearBuffer();
    Diagnostics::info("keypad", "buffer cleared");
    return;
  }
  if (key == '#') { // submit
    if (bufferLen_ == SMARTBOX_OTP_LENGTH) {
      submitReady_ = true;
      Diagnostics::info("keypad", "OTP submit requested (value redacted)");
    } else {
      Diagnostics::warn("keypad", "submit ignored: OTP incomplete");
    }
    return;
  }
  if (key == 'A') {
    finishPressed_ = true;
    Diagnostics::info("keypad", "finish key pressed");
    return;
  }
  // B/C/D no-op (calibration via dashboard only)
  if (key == 'B' || key == 'C' || key == 'D') {
    Diagnostics::info("keypad", "maintenance key ignored (dashboard-only calibration)");
    return;
  }
}

String KeypadInput::takeSubmit() {
  if (!submitReady_) return String();
  submitReady_ = false;
  String otp = String(buffer_);
  clearBuffer(); // never keep OTP after submit
  return otp;
}

bool KeypadInput::consumeFinish() {
  if (!finishPressed_) return false;
  finishPressed_ = false;
  return true;
}

bool KeypadInput::isIdleExpired(uint32_t nowMs) const {
  return bufferLen_ > 0 && (nowMs - lastInputMs_ > SMARTBOX_OTP_IDLE_CLEAR_MS);
}
