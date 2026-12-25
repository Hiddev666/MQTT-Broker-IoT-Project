#include "diagnostics.h"

void Diagnostics::begin() {
  Serial.begin(115200);
  delay(50);
  Serial.println();
  info("boot", "diagnostics ready");
}

static void emit(const char* level, const char* module, const char* msg) {
  Serial.print('[');
  Serial.print(level);
  Serial.print("][");
  Serial.print(module);
  Serial.print("] ");
  Serial.println(msg);
}

void Diagnostics::info(const char* module, const char* msg) { emit("INFO", module, msg); }
void Diagnostics::warn(const char* module, const char* msg) { emit("WARN", module, msg); }
void Diagnostics::error(const char* module, const char* msg) { emit("ERROR", module, msg); }

void Diagnostics::state(DeviceState from, DeviceState to, const char* reason) {
  Serial.print("[STATE] ");
  Serial.print(deviceStateToStr(from));
  Serial.print(" -> ");
  Serial.print(deviceStateToStr(to));
  Serial.print(" reason=");
  Serial.println(reason ? reason : "-");
}

bool Diagnostics::looksLikeOtp(const String& value) {
  if (value.length() != SMARTBOX_OTP_LENGTH) return false;
  for (size_t i = 0; i < value.length(); i++) {
    if (!isDigit(value[i])) return false;
  }
  return true;
}

String Diagnostics::redactOtp(const String& value) {
  if (looksLikeOtp(value)) return String("[REDACTED_OTP]");
  return value;
}

String Diagnostics::redactSecret(const String& value) {
  (void)value;
  return String("[REDACTED_SECRET]");
}
