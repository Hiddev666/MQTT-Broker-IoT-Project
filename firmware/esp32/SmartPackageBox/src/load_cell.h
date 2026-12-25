#pragma once
#include <Arduino.h>
#include <HX711.h>
#include "app_state.h"
#include "config.h"

class LoadCell {
 public:
  void begin();
  void tick(uint32_t nowMs);
  bool tare(uint32_t nowMs);
  bool setCalibrationFactor(float factor);

  ScaleReading reading() const { return reading_; }
  float calibrationFactor() const { return calibrationFactor_; }
  bool isReadyStable() const { return reading_.state == ScaleState::READY && reading_.stable; }
  bool isOverload() const { return reading_.state == ScaleState::OVERLOAD; }

 private:
  static bool isValidRaw(long raw);
  bool readValidBaseline(long& baseline);
  void updateState(uint32_t nowMs, float grams, int32_t raw);
  void logFault(const char* reason, long raw, float grams);

  HX711 hx_;
  ScaleReading reading_;
  float calibrationFactor_ = SMARTBOX_HX711_CALIBRATION_FACTOR;
  long offset_ = 0;
  bool ready_ = false;
  float lastGrams_ = 0;
  uint32_t stableSinceMs_ = 0;
  uint32_t lastSampleMs_ = 0;
  uint32_t lastFaultLogMs_ = 0;
};
