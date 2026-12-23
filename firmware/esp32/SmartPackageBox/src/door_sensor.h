#pragma once
#include "app_state.h"

// Q3/Q15: no reed switch installed. Door state is always UNKNOWN.
class DoorSensor {
 public:
  void begin() {}
  void tick(uint32_t) {}
  DoorState state() const { return DoorState::UNKNOWN; }
  const char* source() const { return "UNKNOWN"; }
  bool stable() const { return true; }
};
