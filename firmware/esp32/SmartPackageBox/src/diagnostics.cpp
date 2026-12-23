#include "diagnostics.h"

static const size_t EARLY_LOG_MAX = 16;
static String earlyLogs_[EARLY_LOG_MAX];
static size_t earlyLogCount_ = 0;
static bool captureEarlyLogs_ = true;
static bool lcdMirrorEnabled_ = true;
static void (*lcdLogSink_)(const char*) = nullptr;

static void mirrorToLcd(const String& line) {
  if (!lcdMirrorEnabled_) return;
  if (lcdLogSink_) {
    lcdLogSink_(line.c_str());
    return;
  }
  if (captureEarlyLogs_) {
    if (earlyLogCount_ < EARLY_LOG_MAX) {
      earlyLogs_[earlyLogCount_++] = line;
    } else {
      // Drop oldest early log to keep the most recent boot lines.
      for (size_t i = 1; i < EARLY_LOG_MAX; i++) earlyLogs_[i - 1] = earlyLogs_[i];
      earlyLogs_[EARLY_LOG_MAX - 1] = line;
    }
  }
}

void Diagnostics::setLcdSink(void (*sink)(const char*)) {
  lcdLogSink_ = sink;
  captureEarlyLogs_ = false;
  if (lcdMirrorEnabled_ && sink) {
    for (size_t i = 0; i < earlyLogCount_; i++) sink(earlyLogs_[i].c_str());
    earlyLogCount_ = 0;
  }
}

void Diagnostics::setLcdMirror(bool enabled) {
  lcdMirrorEnabled_ = enabled;
  if (!enabled) {
    captureEarlyLogs_ = false;
    earlyLogCount_ = 0;
  }
}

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

  String lcdLine = "[";
  lcdLine += level;
  lcdLine += "][";
  lcdLine += module;
  lcdLine += "] ";
  lcdLine += msg ? msg : "";
  mirrorToLcd(lcdLine);
}

void Diagnostics::info(const char* module, const char* msg) { emit("INFO", module, msg); }
void Diagnostics::warn(const char* module, const char* msg) { emit("WARN", module, msg); }
void Diagnostics::error(const char* module, const char* msg) { emit("ERROR", module, msg); }

void Diagnostics::state(DeviceState from, DeviceState to, const char* reason) {
  String line = "[STATE] ";
  line += deviceStateToStr(from);
  line += " -> ";
  line += deviceStateToStr(to);
  line += " reason=";
  line += reason ? reason : "-";
  Serial.println(line);
  mirrorToLcd(line);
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
