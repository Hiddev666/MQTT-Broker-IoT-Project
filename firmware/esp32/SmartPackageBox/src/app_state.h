#pragma once
#include <Arduino.h>

enum class DeviceState : uint8_t {
  BOOT_SAFE,
  CONNECTING,
  IDLE_LOCKED,
  OFFLINE_LOCKED,
  OTP_INPUT,
  OTP_VERIFYING,
  UNLOCKING,
  WAITING_DOOR_OPEN,
  PACKAGE_LOADING,
  FINISH_CHECK,
  WAITING_DOOR_CLOSE,
  LOCKING,
  COMPLETED,
  RECOVERY_REQUIRED,
  MAINTENANCE
};

enum class DoorState : uint8_t { OPEN, CLOSED, UNKNOWN };
enum class ActuatorInferredDoorState : uint8_t { INFERRED_OPEN, INFERRED_CLOSED, UNKNOWN };
enum class ActuatorCommandState : uint8_t { UNLOCK_COMMAND_APPLIED, LOCK_COMMAND_APPLIED, UNKNOWN, FAULT };
enum class ScaleState : uint8_t { READY, UNSTABLE, FAULT, OVERLOAD, UNKNOWN };
enum class ConnectionStage : uint8_t { OFFLINE,
    WIFI_CONNECTING,
    WIFI_CONNECTED,
    WS_CONNECTED,
    MQTT_ONLINE,
    MQTT_SUBSCRIBED,
    SYNCED
};

struct ScaleReading {
  ScaleState state = ScaleState::UNKNOWN;
  int32_t weightGrams = 0;
  bool stable = false;
  int32_t rawValue = 0;
};

struct CommandContext {
  String commandId;
  String transactionId;
  String action;
  String expiresAt;
};

inline const char* deviceStateToStr(DeviceState s) {
  switch (s) {
    case DeviceState::BOOT_SAFE: return "BOOT_SAFE";
    case DeviceState::CONNECTING: return "CONNECTING";
    case DeviceState::IDLE_LOCKED: return "IDLE_LOCKED";
    case DeviceState::OFFLINE_LOCKED: return "OFFLINE_LOCKED";
    case DeviceState::OTP_INPUT: return "OTP_INPUT";
    case DeviceState::OTP_VERIFYING: return "OTP_VERIFYING";
    case DeviceState::UNLOCKING: return "UNLOCKING";
    case DeviceState::WAITING_DOOR_OPEN: return "WAITING_DOOR_OPEN";
    case DeviceState::PACKAGE_LOADING: return "PACKAGE_LOADING";
    case DeviceState::FINISH_CHECK: return "FINISH_CHECK";
    case DeviceState::WAITING_DOOR_CLOSE: return "WAITING_DOOR_CLOSE";
    case DeviceState::LOCKING: return "LOCKING";
    case DeviceState::COMPLETED: return "COMPLETED";
    case DeviceState::RECOVERY_REQUIRED: return "RECOVERY_REQUIRED";
    case DeviceState::MAINTENANCE: return "MAINTENANCE";
  }
  return "UNKNOWN";
}

inline const char* actuatorInferredToStr(ActuatorInferredDoorState s) {
  switch (s) {
    case ActuatorInferredDoorState::INFERRED_OPEN: return "INFERRED_OPEN";
    case ActuatorInferredDoorState::INFERRED_CLOSED: return "INFERRED_CLOSED";
    default: return "UNKNOWN";
  }
}
inline const char* actuatorCommandToStr(ActuatorCommandState s) {
  switch (s) {
    case ActuatorCommandState::UNLOCK_COMMAND_APPLIED: return "UNLOCK_COMMAND_APPLIED";
    case ActuatorCommandState::LOCK_COMMAND_APPLIED: return "LOCK_COMMAND_APPLIED";
    case ActuatorCommandState::FAULT: return "FAULT";
    default: return "UNKNOWN";
  }
}
inline const char* scaleStateToStr(ScaleState s) {
  switch (s) {
    case ScaleState::READY: return "READY";
    case ScaleState::UNSTABLE: return "UNSTABLE";
    case ScaleState::FAULT: return "FAULT";
    case ScaleState::OVERLOAD: return "OVERLOAD";
    default: return "UNKNOWN";
  }
}
inline const char* doorStateToStr(DoorState s) {
  switch (s) {
    case DoorState::OPEN: return "OPEN";
    case DoorState::CLOSED: return "CLOSED";
    default: return "UNKNOWN";
  }
}
