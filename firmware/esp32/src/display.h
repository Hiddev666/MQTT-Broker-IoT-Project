#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include "app_state.h"
#include "config.h"

class Display {
 public:
  void begin();
  void showBoot(const char* line2 = "Boot safe...");
  void showState(DeviceState state, const char* line2 = "");
  void showOtpPrompt(uint8_t digitsEntered);
  void showMessage(const char* line1, const char* line2 = "");

 private:
  void printLine(uint8_t row, const String& text);
  LiquidCrystal_I2C lcd_{SMARTBOX_LCD_I2C_ADDR, SMARTBOX_LCD_COLS, SMARTBOX_LCD_ROWS};
  bool ready_ = false;
};
