#include "load_cell.h"
#include "diagnostics.h"

void LoadCell::begin() {
  hx_.begin(SMARTBOX_PIN_HX711_DT, SMARTBOX_PIN_HX711_SCK);
  hx_.set_scale(calibrationFactor_);
  delay(200);
  if (hx_.is_ready()) {
    hx_.tare(10);
    offset_ = hx_.get_offset();
    ready_ = true;
    reading_.state = ScaleState::READY;
    Diagnostics::info("scale", "HX711 ready (tare baseline set)");
  } else {
    ready_ = false;
    reading_.state = ScaleState::FAULT;
    Diagnostics::warn("scale", "HX711 not ready at boot");
  }
}

void LoadCell::tick(uint32_t nowMs) {
  if (nowMs - lastSampleMs_ < 250) return;
  lastSampleMs_ = nowMs;
  if (!hx_.is_ready()) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    return;
  }
  long raw = hx_.read_average(5);
  float grams = hx_.get_units(5);
  updateState(nowMs, grams, (int32_t)raw);
}

void LoadCell::updateState(uint32_t nowMs, float grams, int32_t raw) {
  reading_.rawValue = raw;
  reading_.weightGrams = (int32_t)lroundf(grams);
  if (reading_.weightGrams < 0) reading_.weightGrams = 0;

  if (grams > SMARTBOX_SCALE_CAPACITY_G) {
    reading_.state = ScaleState::OVERLOAD;
    reading_.stable = false;
    Diagnostics::warn("scale", "overload detected");
    return;
  }
  if (grams < -100) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    Diagnostics::warn("scale", "negative/invalid reading");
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
  if (!hx_.is_ready()) {
    reading_.state = ScaleState::FAULT;
    return false;
  }
  // do not auto-tare on ambiguous restart; explicit command only
  hx_.tare(10);
  offset_ = hx_.get_offset();
  stableSinceMs_ = 0;
  lastGrams_ = 0;
  reading_.weightGrams = 0;
  reading_.stable = false;
  reading_.state = ScaleState::UNSTABLE;
  Diagnostics::info("scale", "tare applied by explicit command");
  (void)nowMs;
  return true;
}

bool LoadCell::setCalibrationFactor(float factor) {
  if (factor <= 0.0f || factor > 100000.0f) return false;
  calibrationFactor_ = factor;
  hx_.set_scale(calibrationFactor_);
  Diagnostics::info("scale", "calibration factor updated");
  return true;
}
