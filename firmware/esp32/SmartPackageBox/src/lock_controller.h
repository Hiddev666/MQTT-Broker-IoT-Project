#pragma once
#include <Arduino.h>
#include "app_state.h"
#include "config.h"

class LockController {
 public:
  void beginSafe(); // MUST be called before Wi-Fi/network
  void lock(const char* reason);
  bool unlock(const char* reason); // blocked in Phase 2 unless gates explicitly enabled
  bool testActuator(const char* action, const char* reason); // gated by SMARTBOX_ALLOW_ACTUATOR_TEST_PHYSICAL
  void tick(uint32_t nowMs);

  ActuatorCommandState actuatorState() const { return actuatorState_; }
  ActuatorInferredDoorState inferredDoorState() const { return inferredDoorState_; }
  bool lockVerified() const { return false; } // no bolt sensor
  bool isEnergized() const { return energized_; }
  uint32_t lastChangeMs() const { return lastChangeMs_; }

 private:
  void applyHardwareLock();
  void applyHardwareUnlock();

  ActuatorCommandState actuatorState_ = ActuatorCommandState::UNKNOWN;
  ActuatorInferredDoorState inferredDoorState_ = ActuatorInferredDoorState::UNKNOWN;
  bool energized_ = false;
  uint32_t lastChangeMs_ = 0;
  uint32_t energizedSinceMs_ = 0;
};
