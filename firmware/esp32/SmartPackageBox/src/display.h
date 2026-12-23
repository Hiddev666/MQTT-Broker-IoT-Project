#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include "app_state.h"
#include "config.h"

class Display {
 public:
  void begin();
  // Boot/MQTT connection log mirror (scrolls through diagnostics lines on the 16x2 LCD).
  void appendBootLog(const char* line);
  void tickBootLog(uint32_t nowMs);
  void finishBootLog();
  bool bootLogActive() const { return logMode_; }

  void showBoot(const char* line2 = "Boot safe...");
  void showState(DeviceState state, const char* line2 = "");
  void showOtpPrompt(uint8_t digitsEntered);
  void showMessage(const char* line1, const char* line2 = "");

 private:
  void printLine(uint8_t row, const String& text);
  void renderCurrentLog();
  void renderDeferred();
  static void onDiagnosticLine(const char* line);

  LiquidCrystal_I2C lcd_{SMARTBOX_LCD_I2C_ADDR, SMARTBOX_LCD_COLS, SMARTBOX_LCD_ROWS};
  bool ready_ = false;

  // Boot-log queue (fixed capacity, no dynamic container growth).
  static const size_t LOG_QUEUE_SIZE = 24;
  static const size_t LOG_LINE_MAX = 96;
  char logQueue_[LOG_QUEUE_SIZE][LOG_LINE_MAX];
  size_t logHead_ = 0;
  size_t logTail_ = 0;
  size_t logCount_ = 0;
  String lastEnqueued_;
  String currentLog_;
  bool logMode_ = false;
  bool logClosing_ = false;
  uint32_t logCloseRequestedMs_ = 0;
  uint32_t logStepMs_ = 0;
  uint16_t logOffset_ = 0;
  bool logRendered_ = false;
  String lastRow0_;
  String lastRow1_;

  // Deferred normal display request while boot log is active.
  enum class DeferredKind : uint8_t { NONE, STATE, MESSAGE, OTP };
  DeferredKind deferredKind_ = DeferredKind::NONE;
  DeviceState deferredState_ = DeviceState::BOOT_SAFE;
  String deferredLine1_;
  String deferredLine2_;
  uint8_t deferredOtpDigits_ = 0;
};
