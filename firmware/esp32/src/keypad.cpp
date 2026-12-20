#include "keypad.h"
#include "diagnostics.h"

// 4x4 keypad default wiring (adjust in wiring doc / config as needed)
static const uint8_t ROW_PINS[SMARTBOX_KEYPAD_ROWS] = {13, 12, 14, 27};
static const uint8_t COL_PINS[SMARTBOX_KEYPAD_COLS] = {33, 32, 15, 25};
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
}

void KeypadInput::clearBuffer() {
  memset(buffer_, 0, sizeof(buffer_));
  bufferLen_ = 0;
  submitReady_ = false;
}

char KeypadInput::scanKey() {
  for (uint8_t r = 0; r < SMARTBOX_KEYPAD_ROWS; r++) {
    digitalWrite(ROW_PINS[r], LOW);
    delayMicroseconds(200);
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
  }
}

void KeypadInput::tick(uint32_t nowMs) {
  if (nowMs - lastScanMs_ < 40) return; // debounce scan rate
  lastScanMs_ = nowMs;
  char key = scanKey();
  if (key == 0) { lastKey_ = 0; return; }
  if (key == lastKey_) return; // simple debounce (edge)
  lastKey_ = key;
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
