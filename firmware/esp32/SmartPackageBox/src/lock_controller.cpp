#include "lock_controller.h"
#include "diagnostics.h"

static inline int relayLockLevel() {
#if SMARTBOX_RELAY_ACTIVE_LOW
  return HIGH; // inactive/high keeps relay off on active-low boards
#else
  return LOW;
#endif
}
static inline int relayUnlockLevel() {
#if SMARTBOX_RELAY_ACTIVE_LOW
  return LOW;
#else
  return HIGH;
#endif
}

void LockController::applyHardwareLock() {
  digitalWrite(SMARTBOX_PIN_RELAY, relayLockLevel());
  energized_ = false;
}

void LockController::applyHardwareUnlock() {
  // Safety gate: physical unlock requires waiver + flyback installed + explicit build gate.
#if !(SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW && SMARTBOX_Q15_RISK_ACCEPTED && SMARTBOX_FLYBACK_INSTALLED)
  Diagnostics::warn("lock", "unlock blocked by safety gate (waiver/flyback/build)");
  applyHardwareLock();
  actuatorState_ = ActuatorCommandState::LOCK_COMMAND_APPLIED;
  inferredDoorState_ = ActuatorInferredDoorState::INFERRED_CLOSED;
  return;
#else
  digitalWrite(SMARTBOX_PIN_RELAY, relayUnlockLevel());
  energized_ = true;
  energizedSinceMs_ = millis();
#endif
}

void LockController::beginSafe() {
  pinMode(SMARTBOX_PIN_RELAY, OUTPUT);
  applyHardwareLock(); // safe default before anything else
  actuatorState_ = ActuatorCommandState::LOCK_COMMAND_APPLIED;
  inferredDoorState_ = ActuatorInferredDoorState::INFERRED_CLOSED; // inferred only, never physical proof
  lastChangeMs_ = millis();
  Diagnostics::info("lock", "boot-safe lock applied (relay default locked)");
}

void LockController::lock(const char* reason) {
  applyHardwareLock();
  actuatorState_ = ActuatorCommandState::LOCK_COMMAND_APPLIED;
  inferredDoorState_ = ActuatorInferredDoorState::INFERRED_CLOSED; // Q15=C inference only
  lastChangeMs_ = millis();
  Diagnostics::info("lock", reason ? reason : "lock applied");
}

bool LockController::unlock(const char* reason) {
  // Extra guard: never unlock unless explicitly enabled for gated physical tests.
  if (!(SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW && SMARTBOX_Q15_RISK_ACCEPTED && SMARTBOX_FLYBACK_INSTALLED)) {
    Diagnostics::warn("lock", "unlock request ignored; safety gate active");
    lock("safety_gate_forced_lock");
    return false;
  }
  applyHardwareUnlock();
  if (energized_) {
    actuatorState_ = ActuatorCommandState::UNLOCK_COMMAND_APPLIED;
    inferredDoorState_ = ActuatorInferredDoorState::INFERRED_OPEN; // Q15=C inference only
    lastChangeMs_ = millis();
    Diagnostics::info("lock", reason ? reason : "unlock applied (gated)");
    return true;
  }
  return false;
}

bool LockController::testActuator(const char* action, const char* reason) {
#if !SMARTBOX_ALLOW_ACTUATOR_TEST_PHYSICAL
  (void)action;
  (void)reason;
  Diagnostics::warn("lock", "actuator test blocked (enable SMARTBOX_ALLOW_ACTUATOR_TEST_PHYSICAL)");
  return false;
#else
  if (action && strcmp(action, "UNLOCK") == 0) {
    digitalWrite(SMARTBOX_PIN_RELAY, relayUnlockLevel());
    energized_ = true;
    energizedSinceMs_ = millis();
    actuatorState_ = ActuatorCommandState::UNLOCK_COMMAND_APPLIED;
    inferredDoorState_ = ActuatorInferredDoorState::INFERRED_OPEN; // inference only
    lastChangeMs_ = millis();
    Diagnostics::info("lock", reason ? reason : "actuator test UNLOCK");
    return true;
  }
  if (action && strcmp(action, "LOCK") == 0) {
    applyHardwareLock();
    actuatorState_ = ActuatorCommandState::LOCK_COMMAND_APPLIED;
    inferredDoorState_ = ActuatorInferredDoorState::INFERRED_CLOSED; // inference only
    lastChangeMs_ = millis();
    Diagnostics::info("lock", reason ? reason : "actuator test LOCK");
    return true;
  }
  Diagnostics::warn("lock", "actuator test unknown action");
  return false;
#endif
}

void LockController::tick(uint32_t nowMs) {
  // Fail-safe: never keep solenoid energized beyond max duty window.
  if (!energized_) return;
  uint32_t elapsed;
  if (nowMs >= energizedSinceMs_) {
    elapsed = nowMs - energizedSinceMs_;
  } else {
    // energizedSinceMs_ was sampled with millis() inside a handler later in the
    // same loop iteration than the captured nowMs; treat small backwards delta as 0.
    uint32_t back = energizedSinceMs_ - nowMs;
    elapsed = (back < 5000) ? 0 : (nowMs - energizedSinceMs_); // large delta = real uint32 wrap
  }
  if (elapsed > SMARTBOX_SOLENOID_MAX_ENERGIZED_MS) {
    Diagnostics::warn("lock", "max energize window exceeded; forcing lock");
    lock("duty_cycle_timeout");
  }
}
