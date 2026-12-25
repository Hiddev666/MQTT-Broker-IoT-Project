#include "load_cell.h"
#include "diagnostics.h"

// HX711 24-bit signed ADC saturates at these extremes when excitation/signal
// wiring is open or DT is stuck. Treat them as invalid sensor readings.
bool LoadCell::isValidRaw(long raw) {
  return raw != 8388607L && raw != -8388608L && labs(raw) < 8000000L;
}

bool LoadCell::readValidBaseline(long& baseline) {
  // Wait for a real conversion instead of assuming the chip is settled right after power-on.
  if (!hx_.wait_ready_timeout(2000, 10)) return false;
  long first = hx_.read();
  if (!isValidRaw(first)) return false;
  // DT stuck LOW shifts in all 1s (-1 as signed 24-bit); reject that signature.
  bool allMinusOne = (first == -1L);
  for (int i = 0; i < 4; i++) {
    if (!hx_.wait_ready_timeout(500, 5)) return false;
    long sample = hx_.read();
    if (!isValidRaw(sample)) return false;
    if (sample != -1L) allMinusOne = false;
  }
  if (allMinusOne) return false;
  baseline = hx_.read_average(20);
  return isValidRaw(baseline);
}

void LoadCell::logFault(const char* reason, long raw, float grams) {
  const uint32_t now = millis();
  if (now - lastFaultLogMs_ < 10000) return;
  lastFaultLogMs_ = now;
  String msg = String(reason) + " (raw=" + String(raw) + " offset=" + String(offset_) +
               " grams=" + String(grams, 1) + " factor=" + String(calibrationFactor_, 3) + ")";
  Diagnostics::warn("scale", msg.c_str());
}

void LoadCell::begin() {
  hx_.begin(SMARTBOX_PIN_HX711_DT, SMARTBOX_PIN_HX711_SCK);
  hx_.set_scale(calibrationFactor_);
  delay(200);
  long baseline = 0;
  ready_ = readValidBaseline(baseline);
  if (!ready_) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    String msg = "HX711 baseline invalid/not ready (check DT/SCK wiring: DT=" +
                 String(SMARTBOX_PIN_HX711_DT) + " SCK=" + String(SMARTBOX_PIN_HX711_SCK) + ")";
    Diagnostics::warn("scale", msg.c_str());
    return;
  }
  hx_.set_offset(baseline);
  offset_ = baseline;
  stableSinceMs_ = 0;
  lastGrams_ = 0;
  reading_.rawValue = baseline;
  reading_.weightGrams = 0;
  reading_.stable = false;
  reading_.state = ScaleState::UNSTABLE; // require stability window before READY
  String msg = "HX711 baseline set (raw=" + String(baseline) + ")";
  Diagnostics::info("scale", msg.c_str());
}

void LoadCell::tick(uint32_t nowMs) {
  if (nowMs - lastSampleMs_ < 250) return;
  lastSampleMs_ = nowMs;
  if (!ready_ || !hx_.is_ready()) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    logFault("HX711 not ready", reading_.rawValue, NAN);
    return;
  }
  // Use a single sample for both rawValue and grams so diagnostics stay consistent.
  long raw = hx_.read_average(5);
  if (!isValidRaw(raw)) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    logFault("HX711 invalid/saturated reading", raw, NAN);
    return;
  }
  float grams = (float)(raw - offset_) / calibrationFactor_;
  updateState(nowMs, grams, (int32_t)raw);
}

void LoadCell::updateState(uint32_t nowMs, float grams, int32_t raw) {
  reading_.rawValue = raw;
  reading_.weightGrams = (int32_t)lroundf(grams);
  if (reading_.weightGrams < 0) reading_.weightGrams = 0;

  if (grams > SMARTBOX_SCALE_CAPACITY_G) {
    reading_.state = ScaleState::OVERLOAD;
    reading_.stable = false;
    logFault("overload detected", raw, grams);
    return;
  }
  if (grams < -100) {
    reading_.state = ScaleState::FAULT;
    reading_.stable = false;
    logFault("negative/invalid reading", raw, grams);
    return;
  }
  if (grams < 0) grams = 0;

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
  long baseline = 0;
  if (!readValidBaseline(baseline)) {
    ready_ = false;
    reading_.state = ScaleState::FAULT;
    Diagnostics::warn("scale", "tare rejected: HX711 baseline invalid/not ready");
    return false;
  }
  hx_.set_offset(baseline);
  offset_ = baseline;
  ready_ = true;
  stableSinceMs_ = 0;
  lastGrams_ = 0;
  reading_.rawValue = baseline;
  reading_.weightGrams = 0;
  reading_.stable = false;
  reading_.state = ScaleState::UNSTABLE;
  String msg = "tare applied by explicit command (raw=" + String(baseline) + ")";
  Diagnostics::info("scale", msg.c_str());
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
