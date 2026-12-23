#pragma once
#include <Arduino.h>
#include "config.h"

class DeviceStorage {
 public:
  void begin();
  bool hasCalibrationFactor() const;
  float calibrationFactor() const;
  void setCalibrationFactor(float factor);

  // bounded command-id dedupe cache (RAM + persisted best-effort)
  bool hasProcessedCommand(const String& commandId) const;
  void markProcessedCommand(const String& commandId);

  String deviceId() const;

 private:
  float calibrationFactor_ = SMARTBOX_HX711_CALIBRATION_FACTOR;
  bool hasCalibration_ = false;
  String commandIds_[SMARTBOX_COMMAND_DEDUP_CACHE_SIZE];
  size_t commandIndex_ = 0;
  size_t commandCount_ = 0;
};
