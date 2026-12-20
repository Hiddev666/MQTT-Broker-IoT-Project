#pragma once
#include "app_state.h"

class ActuatorInference {
 public:
  ActuatorInferredDoorState infer(ActuatorCommandState cmd) const {
    switch (cmd) {
      case ActuatorCommandState::UNLOCK_COMMAND_APPLIED:
        return ActuatorInferredDoorState::INFERRED_OPEN;
      case ActuatorCommandState::LOCK_COMMAND_APPLIED:
        return ActuatorInferredDoorState::INFERRED_CLOSED;
      default:
        return ActuatorInferredDoorState::UNKNOWN;
    }
  }
};
