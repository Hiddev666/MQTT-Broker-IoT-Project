#include "device_storage.h"
#include <Preferences.h>

static Preferences prefs;

void DeviceStorage::begin() {
  prefs.begin("smartbox", false);
  hasCalibration_ = prefs.isKey("cal_factor");
  if (hasCalibration_) {
    calibrationFactor_ = prefs.getFloat("cal_factor", SMARTBOX_HX711_CALIBRATION_FACTOR);
    // Legacy factor from the previous HX711 library; migrate to the validated HX711_ADC factor.
    if (fabsf(calibrationFactor_ - 101.785f) < 0.001f) {
      setCalibrationFactor(SMARTBOX_HX711_CALIBRATION_FACTOR);
    }
  }
  // command cache is intentionally RAM-bounded for Phase 2; backend remains source of truth.
}

bool DeviceStorage::hasCalibrationFactor() const { return hasCalibration_; }
float DeviceStorage::calibrationFactor() const { return calibrationFactor_; }

void DeviceStorage::setCalibrationFactor(float factor) {
  if (factor <= 0.0f) return;
  calibrationFactor_ = factor;
  hasCalibration_ = true;
  prefs.putFloat("cal_factor", factor);
}

bool DeviceStorage::hasProcessedCommand(const String& commandId) const {
  if (commandId.isEmpty()) return false;
  for (size_t i = 0; i < commandCount_; i++) {
    if (commandIds_[i] == commandId) return true;
  }
  return false;
}

void DeviceStorage::markProcessedCommand(const String& commandId) {
  if (commandId.isEmpty() || hasProcessedCommand(commandId)) return;
  commandIds_[commandIndex_] = commandId;
  commandIndex_ = (commandIndex_ + 1) % SMARTBOX_COMMAND_DEDUP_CACHE_SIZE;
  if (commandCount_ < SMARTBOX_COMMAND_DEDUP_CACHE_SIZE) commandCount_++;
}

String DeviceStorage::deviceId() const { return String(SMARTBOX_DEVICE_ID); }
