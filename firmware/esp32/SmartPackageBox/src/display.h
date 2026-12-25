#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include "app_state.h"
#include "config.h"

// Staged boot/connection milestones shown on LCD (replaces full log mirroring).
enum class BootStage : uint8_t {
  BOOT,
  WIFI_CONNECTING,
  NTP_SYNC,
  WSS_CONNECTING,
  WSS_HANDSHAKE,
  MQTT_CONNECTED
};

class Display {
 public:
  void begin();
  void showBootStage(BootStage stage);
  void finishBootStage();
  bool bootStageActive() const { return bootStageActive_; }

  void showBoot(const char* line2 = "Boot safe...");
  void showState(DeviceState state, const char* line2 = "");
  void showOtpPrompt(uint8_t digitsEntered);
  void showMessage(const char* line1, const char* line2 = "");

 private:
  void printLine(uint8_t row, const String& text);
  void renderDeferred();

  LiquidCrystal_I2C lcd_{SMARTBOX_LCD_I2C_ADDR, SMARTBOX_LCD_COLS, SMARTBOX_LCD_ROWS};
  bool ready_ = false;
  bool bootStageActive_ = false;
  BootStage currentStage_ = BootStage::BOOT;

  // Deferred normal display request while boot stages are active.
  enum class DeferredKind : uint8_t { NONE, STATE, MESSAGE, OTP };
  DeferredKind deferredKind_ = DeferredKind::NONE;
  DeviceState deferredState_ = DeviceState::BOOT_SAFE;
  String deferredLine1_;
  String deferredLine2_;
  uint8_t deferredOtpDigits_ = 0;
};
