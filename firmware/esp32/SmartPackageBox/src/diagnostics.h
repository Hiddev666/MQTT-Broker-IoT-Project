#pragma once
#include <Arduino.h>
#include "app_state.h"
#include "config.h"

class Diagnostics {
 public:
  static void begin();
  static void info(const char* module, const char* msg);
  static void warn(const char* module, const char* msg);
  static void error(const char* module, const char* msg);
  static void state(DeviceState from, DeviceState to, const char* reason);

  // Redaction helpers: never log OTP/secret values.
  static String redactOtp(const String& value);
  static String redactSecret(const String& value);
  static bool looksLikeOtp(const String& value);
};
