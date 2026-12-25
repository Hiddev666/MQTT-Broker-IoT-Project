#pragma once
#include <Arduino.h>
#include <HX711_ADC.h>
#include "app_state.h"
#include "config.h"

class LoadCell {
 public:
  LoadCell() : hx_(SMARTBOX_PIN_HX711_DT, SMARTBOX_PIN_HX711_SCK) {}

  void begin();
  void tick(uint32_t nowMs);
  bool tare(uint32_t nowMs);
  bool setCalibrationFactor(float factor);

  ScaleReading reading() const { return reading_; }
  float calibrationFactor() const { return calibrationFactor_; }
  bool isReadyStable() const { return reading_.state == ScaleState::READY && reading_.stable; }
  bool isOverload() const { return reading_.state == ScaleState::OVERLOAD; }

 private:
  void updateState(uint32_t nowMs, float grams, int32_t raw);
  void logFault(const char* reason);

  HX711_ADC hx_;
  ScaleReading reading_;
  float calibrationFactor_ = SMARTBOX_HX711_CALIBRATION_FACTOR;
  bool ready_ = false;
  float lastGrams_ = 0;
  uint32_t stableSinceMs_ = 0;
  uint32_t lastSampleMs_ = 0;
  uint32_t lastFaultLogMs_ = 0;
};
