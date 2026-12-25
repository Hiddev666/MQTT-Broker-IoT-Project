#include "load_cell.h"
#include "diagnostics.h"

void LoadCell::logFault(const char* reason) {
  const uint32_t now = millis();
  if (now - lastFaultLogMs_ < 10000) return;
  lastFaultLogMs_ = now;
  String msg = String(reason) + " (offset=" + String(hx_.getTareOffset()) +
               " calFactor=" + String(calibrationFactor_, 3) + ")";
  Diagnostics::warn("scale", msg.c_str());
}

void LoadCell::begin() {
  // Matches the validated HX711_ADC bench sketch: begin() -> start(2000) -> setCalFactor().
  hx_.begin();
  hx_.start(2000);
  hx_.setCalFactor(calibrationFactor_);
  ready_ = !hx_.getTareTimeoutFlag();
  if (!ready_) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    String msg = "HX711_ADC tare timeout at boot (check DT/SCK: DT=" +
                 String(SMARTBOX_PIN_HX711_DT) + " SCK=" + String(SMARTBOX_PIN_HX711_SCK) + ")";
    Diagnostics::warn("scale", msg.c_str());
    return;
  }
  stableSinceMs_ = 0;
  lastGrams_ = 0;
  reading_.rawValue = hx_.getTareOffset();
  reading_.weightGrams = 0;
  reading_.stable = false;
  reading_.state = ScaleState::UNSTABLE; // require stability window before READY
  String msg = "HX711_ADC ready (start(2000), calFactor=" + String(calibrationFactor_, 3) + ")";
  Diagnostics::info("scale", msg.c_str());
}

void LoadCell::tick(uint32_t nowMs) {
  if (!ready_) {
    // Retry initialization periodically if wiring/power was not ready at boot.
    if (nowMs - lastFaultLogMs_ < 10000) return;
    lastFaultLogMs_ = nowMs;
    begin();
    return;
  }
  // Keep the HX711_ADC moving-average dataset fresh on every loop, as in the bench sketch.
  hx_.update();
  if (nowMs - lastSampleMs_ < 250) return;
  lastSampleMs_ = nowMs;
  if (hx_.getSignalTimeoutFlag()) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    logFault("HX711 signal timeout");
    return;
  }
  float grams = hx_.getData();
  // Reconstruct smoothed raw ADC count from getData() and tare offset for diagnostics.
  int32_t raw = (int32_t)lroundf(grams * calibrationFactor_ + (float)hx_.getTareOffset());
  updateState(nowMs, grams, raw);
}

void LoadCell::updateState(uint32_t nowMs, float grams, int32_t raw) {
  if (grams < 0) grams = 0; // clamp negative noise, same as validated bench sketch
  reading_.rawValue = raw;
  reading_.weightGrams = (int32_t)lroundf(grams);

  if (grams > SMARTBOX_SCALE_CAPACITY_G) {
    reading_.state = ScaleState::OVERLOAD;
    reading_.stable = false;
    logFault("overload detected");
    return;
  }

  float delta = fabsf(grams - lastGrams_);
  if (delta <= SMARTBOX_WEIGHT_STABLE_DELTA_G) {
    if (stableSinceMs_ == 0) stableSinceMs_ = nowMs;
    reading_.stable = (nowMs - stableSinceMs_) >= SMARTBOX_WEIGHT_STABLE_MS;
    reading_.state = reading_.stable ? ScaleState::READY : ScaleState::UNSTABLE;
  } else {
    stableSinceMs_ = 0;
    reading_.stable = false;
    reading_.state = ScaleState::UNSTABLE;
  }
  lastGrams_ = grams;
}

bool LoadCell::tare(uint32_t nowMs) {
  if (!ready_) return false;
  hx_.tare();
  if (hx_.getTareTimeoutFlag()) {
    reading_.state = ScaleState::FAULT;
    Diagnostics::warn("scale", "tare rejected: HX711_ADC tare timeout");
    return false;
  }
  stableSinceMs_ = 0;
  lastGrams_ = 0;
  reading_.rawValue = hx_.getTareOffset();
  reading_.weightGrams = 0;
  reading_.stable = false;
  reading_.state = ScaleState::UNSTABLE;
  String msg = "tare applied by explicit command (offset=" + String(hx_.getTareOffset()) + ")";
  Diagnostics::info("scale", msg.c_str());
  (void)nowMs;
  return true;
}

bool LoadCell::setCalibrationFactor(float factor) {
  if (factor <= 0.0f || factor > 100000.0f) return false;
  calibrationFactor_ = factor;
  hx_.setCalFactor(factor);
  String msg = "calibration factor updated (" + String(factor, 3) + ")";
  Diagnostics::info("scale", msg.c_str());
  return true;
}
