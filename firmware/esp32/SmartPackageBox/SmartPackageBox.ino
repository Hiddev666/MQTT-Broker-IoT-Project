#include <Arduino.h>
#include <time.h>

#include "src/config.h"
#include "src/app_state.h"
#include "src/diagnostics.h"
#include "src/device_storage.h"
#include "src/lock_controller.h"
#include "src/wifi_manager.h"
#include "src/door_sensor.h"
#include "src/actuator_inference.h"
#include "src/keypad.h"
#include "src/display.h"
#include "src/load_cell.h"
#include "src/message_codec.h"
#include "src/mqtt_client.h"

static DeviceStorage storage;
static LockController lockController;
static WifiManager wifi;
static DoorSensor doorSensor;
static ActuatorInference actuatorInference;
static KeypadInput keypad;
static Display display;
static LoadCell loadCell;
static MqttClient mqtt;

static DeviceState state = DeviceState::BOOT_SAFE;
static DeviceState lastPublishedState = DeviceState::BOOT_SAFE;
static String activeTransactionId = "";
static String activeCommandId = "";
static String lastFinishRequestId = "";
static uint32_t stateEnteredMs = 0;
static uint32_t lastHealthMs = 0;
static uint32_t lastTelemetryMs = 0;
static uint8_t lastShownOtpDigits = 255;
static bool clockReady = false;
static bool syncCompleted = false;

static void setState(DeviceState next, const char* reason) {
  if (next == state) return;
  Diagnostics::state(state, next, reason);
  state = next;
  stateEnteredMs = millis();
  lastShownOtpDigits = 255; // force OTP prompt refresh on next OTP_INPUT
  display.showState(state);
}

static String deviceId() { return storage.deviceId(); }

static void publishStatus(bool online) {
  const auto reading = loadCell.reading();
  String payload = MessageCodec::buildStatusJson(deviceId(), online, state,
    actuatorInference.infer(lockController.actuatorState()),
    lockController.actuatorState(), reading.state, reading.weightGrams,
    wifi.connected() ? wifi.rssi() : 0, millis() / 1000);
  mqtt.publish(MessageCodec::topicStatus(deviceId()), payload, true, 1);
}

static void publishHealth() {
  String payload = MessageCodec::buildHealthEvent(deviceId(), activeTransactionId, state,
    wifi.connected() ? wifi.rssi() : 0, millis() / 1000);
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/device/health"), payload, false, 1);
}

static void publishScale() {
  String payload = MessageCodec::buildScaleReadingEvent(deviceId(), activeTransactionId, loadCell.reading());
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/scale/reading"), payload, false, 0);
}

static void publishDoorAndActuator() {
  String door = MessageCodec::buildDoorStateEvent(deviceId(), activeTransactionId);
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/door/state"), door, false, 1);
  String act = MessageCodec::buildActuatorInferredEvent(deviceId(), activeTransactionId,
    actuatorInference.infer(lockController.actuatorState()), lockController.actuatorState());
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/actuator/inferred-state"), act, false, 1);
}

static void publishSyncRequest(const char* reason) {
  String payload = MessageCodec::buildSyncRequestEvent(deviceId(), reason);
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "commands/sync/request"), payload, false, 1);
}

static void publishAccessAck(const String& cmdId, const String& txId, bool accepted, const char* reason) {
  String payload = MessageCodec::buildAccessAck(deviceId(), txId, cmdId, accepted, state, reason);
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/access/ack"), payload, false, 1);
}

static void publishFinishRequest(const ScaleReading& reading) {
  lastFinishRequestId = MessageCodec::newMessageId();
  String payload = MessageCodec::buildFinishRequestEvent(deviceId(), activeTransactionId, lastFinishRequestId,
    reading, actuatorInference.infer(lockController.actuatorState()));
  bool sent = mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/delivery/finish-request"), payload, false, 1);
  if (sent) {
    Diagnostics::info("finish", "finish request sent");
    setState(DeviceState::WAITING_DOOR_CLOSE, "finish_requested");
  } else {
    Diagnostics::warn("finish", "finish request publish failed");
    setState(DeviceState::RECOVERY_REQUIRED, "finish_publish_failed");
  }
}

static void publishCompletionIfAllowed(const ScaleReading& reading) {
  if (!physicalFlowEnabled()) {
    Diagnostics::warn("completion", "completion blocked: physical gate/waiver not enabled");
    setState(DeviceState::RECOVERY_REQUIRED, "completion_gate_blocked");
    return;
  }
  const auto inferred = actuatorInference.infer(lockController.actuatorState());
  if (inferred != ActuatorInferredDoorState::INFERRED_CLOSED) {
    Diagnostics::warn("completion", "completion blocked: lock not inferred closed");
    setState(DeviceState::RECOVERY_REQUIRED, "not_inferred_closed");
    return;
  }
  String requestId = lastFinishRequestId.length() > 0 ? lastFinishRequestId : MessageCodec::newMessageId();
  String payload = MessageCodec::buildDeliveryCompletedEvent(deviceId(), activeTransactionId, requestId, reading.weightGrams);
  bool sent = mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/delivery/completed"), payload, false, 1);
  if (!sent) {
    Diagnostics::warn("completion", "completed event publish failed");
    setState(DeviceState::RECOVERY_REQUIRED, "completion_publish_failed");
    return;
  }
  Diagnostics::info("completion", "completion sent (SOLENOID_INFERRED, door UNKNOWN)");
  setState(DeviceState::COMPLETED, "completion_sent");
}

static void publishCalibrationResult(const String& txId, const String& requestId, const char* status,
                                     float factor, const char* message) {
  String payload = MessageCodec::buildCalibrationResultEvent(deviceId(), txId, requestId, status,
                                                             loadCell.reading(), factor, message);
  mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/maintenance/calibration-result"), payload, false, 1);
}

static void publishActuatorTestResult(const String& txId, const String& requestId, const char* status,
                                      const char* message) {
  // Note: no dedicated contract event type for actuator-test-result; report via
  // status/actuator-inferred-state and serial logs to avoid worker rejection.
  (void)txId; (void)requestId; (void)status; (void)message;
}

static bool ensureClock() {
  time_t now = time(nullptr);
  if (now > 1700000000) {
    if (!clockReady) Diagnostics::info("time", "NTP clock synced");
    clockReady = true;
    MessageCodec::setNowEpochSec((uint32_t)now);
    mqtt.setClockReady(true);
    return true;
  }
  return false;
}

static bool physicalFlowEnabled() {
  return SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW && SMARTBOX_Q15_RISK_ACCEPTED && SMARTBOX_FLYBACK_INSTALLED;
}

static bool canAcceptUnlock() {
  if (!syncCompleted) return false;
  if (state != DeviceState::IDLE_LOCKED && state != DeviceState::OTP_VERIFYING) return false;
  if (loadCell.isOverload()) return false;
  if (loadCell.reading().state == ScaleState::FAULT) return false;
  return true;
}

static bool transactionActive() {
  return state == DeviceState::OTP_INPUT || state == DeviceState::OTP_VERIFYING ||
         state == DeviceState::UNLOCKING || state == DeviceState::WAITING_DOOR_OPEN ||
         state == DeviceState::PACKAGE_LOADING || state == DeviceState::FINISH_CHECK ||
         state == DeviceState::WAITING_DOOR_CLOSE || state == DeviceState::LOCKING;
}

static void handleCommand(const String& topic, const String& payload) {
  (void)topic;
  Diagnostics::info("mqtt", "command received (payload redacted)");
  ParsedCommand cmd = MessageCodec::parseCommand(payload);
  if (!cmd.valid) {
    Diagnostics::warn("cmd", cmd.rawReason.c_str());
    return;
  }
  if (storage.hasProcessedCommand(cmd.commandId)) {
    Diagnostics::warn("cmd", "duplicate commandId ignored");
    if (cmd.type == "access.grant" || cmd.type == "access.reject") {
      publishAccessAck(cmd.commandId, cmd.transactionId, false, "duplicate_command");
    }
    return;
  }
  uint32_t nowEpoch = MessageCodec::nowEpochSec();
  if (MessageCodec::isExpired(cmd.expiresAt, nowEpoch)) {
    Diagnostics::warn("cmd", "expired command ignored");
    storage.markProcessedCommand(cmd.commandId);
    if (cmd.type == "access.grant" || cmd.type == "access.reject") {
      publishAccessAck(cmd.commandId, cmd.transactionId, false, "expired_command");
    }
    return;
  }

  if (cmd.type == "access.grant") {
    if (!canAcceptUnlock()) {
      storage.markProcessedCommand(cmd.commandId);
      publishAccessAck(cmd.commandId, cmd.transactionId, false, "device_not_ready");
      if (state == DeviceState::OTP_VERIFYING || state == DeviceState::OTP_INPUT) {
        setState(DeviceState::RECOVERY_REQUIRED, "grant_device_not_ready");
      }
      return;
    }
    if (!physicalFlowEnabled()) {
      storage.markProcessedCommand(cmd.commandId);
      Diagnostics::warn("gate", "physical flow blocked (waiver/flyback/build gate)");
      publishAccessAck(cmd.commandId, cmd.transactionId, false, "physical_gate_blocked");
      if (state == DeviceState::OTP_VERIFYING || state == DeviceState::OTP_INPUT) {
        setState(DeviceState::RECOVERY_REQUIRED, "grant_physical_gate_blocked");
      }
      return;
    }
    storage.markProcessedCommand(cmd.commandId);
    activeTransactionId = cmd.transactionId;
    activeCommandId = cmd.commandId;
    setState(DeviceState::UNLOCKING, "access_grant");
    bool unlocked = lockController.unlock("grant_unlock");
    publishAccessAck(cmd.commandId, cmd.transactionId, unlocked, unlocked ? "unlock_applied" : "unlock_blocked");
    publishDoorAndActuator();
    if (unlocked) {
      setState(DeviceState::WAITING_DOOR_OPEN, "unlock_window");
    } else {
      setState(DeviceState::RECOVERY_REQUIRED, "unlock_failed");
    }
    return;
  }

  if (cmd.type == "access.reject") {
    storage.markProcessedCommand(cmd.commandId);
    publishAccessAck(cmd.commandId, cmd.transactionId, true, "reject_ack");
    if (state == DeviceState::OTP_VERIFYING || state == DeviceState::OTP_INPUT) {
      setState(DeviceState::IDLE_LOCKED, "otp_rejected");
    }
    return;
  }

  if (cmd.type == "delivery.finish-result") {
    storage.markProcessedCommand(cmd.commandId);
    if (cmd.requestId.length() > 0 && lastFinishRequestId.length() > 0 && cmd.requestId != lastFinishRequestId) {
      Diagnostics::warn("cmd", "finish-result requestId mismatch");
      return;
    }
    if (!cmd.accepted) {
      Diagnostics::warn("cmd", "finish-result rejected by backend");
      setState(DeviceState::PACKAGE_LOADING, "finish_rejected");
      return;
    }
    Diagnostics::info("cmd", "finish-result accepted");
    setState(DeviceState::WAITING_DOOR_CLOSE, "finish_result_accepted");
    // lock is applied after operator closes door and presses finish flow settles;
    // actual completion is emitted only after LOCK is applied and inferred closed.
    lockController.lock("finish_accepted_lock");
    publishDoorAndActuator();
    if (lockController.actuatorState() == ActuatorCommandState::LOCK_COMMAND_APPLIED) {
      publishCompletionIfAllowed(loadCell.reading());
    } else {
      Diagnostics::warn("lock", "lock not applied after finish");
      setState(DeviceState::RECOVERY_REQUIRED, "lock_not_applied");
    }
    return;
  }

  if (cmd.type == "sync.response") {
    storage.markProcessedCommand(cmd.commandId);
    syncCompleted = true;
    display.finishBootStage();
    Diagnostics::info("sync", "sync response received");
    if (state == DeviceState::CONNECTING || state == DeviceState::RECOVERY_REQUIRED) {
      setState(DeviceState::IDLE_LOCKED, "sync_ok");
    }
    return;
  }

  if (cmd.type == "maintenance.calibration") {
    storage.markProcessedCommand(cmd.commandId);
    if (transactionActive()) {
      publishCalibrationResult(cmd.transactionId, cmd.requestId, "REJECTED", loadCell.calibrationFactor(), "transaction_active");
      return;
    }
    if (loadCell.reading().state != ScaleState::READY && loadCell.reading().state != ScaleState::UNSTABLE) {
      // allow tare attempt only when sensor is not fault/overload
      if (loadCell.reading().state == ScaleState::FAULT || loadCell.reading().state == ScaleState::OVERLOAD) {
        publishCalibrationResult(cmd.transactionId, cmd.requestId, "FAILED", loadCell.calibrationFactor(), "scale_not_ready");
        return;
      }
    }
    if (cmd.action == "TARE") {
      bool ok = loadCell.tare(millis());
      publishCalibrationResult(cmd.transactionId, cmd.requestId, ok ? "OK" : "FAILED", loadCell.calibrationFactor(), ok ? "tare_applied" : "tare_failed");
      return;
    }
    if (cmd.action == "SET_CALIBRATION_FACTOR") {
      if (isnan(cmd.calibrationFactor) || cmd.calibrationFactor <= 0) {
        publishCalibrationResult(cmd.transactionId, cmd.requestId, "REJECTED", loadCell.calibrationFactor(), "invalid_factor");
        return;
      }
      bool ok = loadCell.setCalibrationFactor(cmd.calibrationFactor);
      if (ok) storage.setCalibrationFactor(cmd.calibrationFactor);
      publishCalibrationResult(cmd.transactionId, cmd.requestId, ok ? "OK" : "FAILED", loadCell.calibrationFactor(), ok ? "factor_updated" : "factor_rejected");
      return;
    }
    publishCalibrationResult(cmd.transactionId, cmd.requestId, "REJECTED", loadCell.calibrationFactor(), "unknown_action");
    return;
  }

  if (cmd.type == "maintenance.actuator-test") {
    storage.markProcessedCommand(cmd.commandId);
    if (transactionActive()) {
      Diagnostics::warn("actuator_test", "rejected: transaction active");
      publishActuatorTestResult(cmd.transactionId, cmd.requestId, "REJECTED", "transaction_active");
      return;
    }
    bool ok = lockController.testActuator(cmd.action.c_str(), cmd.requestId.c_str());
    Diagnostics::info("actuator_test", ok ? "applied" : "blocked/failed");
    publishActuatorTestResult(cmd.transactionId, cmd.requestId, ok ? "OK" : "FAILED", ok ? "actuator_test_applied" : "actuator_test_blocked_enable_flag");
    publishDoorAndActuator();
    publishStatus(true);
    return;
  }

  Diagnostics::warn("cmd", "unknown command type");
}

static void onMqttMessage(const String& topic, const String& payload) {
  handleCommand(topic, payload);
}

static void handleKeypad() {
  if (keypad.isIdleExpired(millis())) {
    keypad.clearBuffer();
    Diagnostics::info("keypad", "OTP buffer cleared by idle timeout");
    if (state == DeviceState::OTP_INPUT) {
      display.showOtpPrompt(0);
      lastShownOtpDigits = 0;
    }
  }

  if (keypad.length() > 0 && state == DeviceState::IDLE_LOCKED) {
    setState(DeviceState::OTP_INPUT, "otp_input_started");
  }
  if (state == DeviceState::OTP_INPUT) {
    // Only touch I2C LCD when the digit count changes; continuous writes steal loop time.
    const uint8_t digits = (uint8_t)keypad.length();
    if (digits != lastShownOtpDigits) {
      display.showOtpPrompt(digits);
      lastShownOtpDigits = digits;
    }
  }

  if (keypad.hasSubmit()) {
    String otp = keypad.takeSubmit(); // returns and clears
    if (!Diagnostics::looksLikeOtp(otp)) {
      Diagnostics::warn("otp", "invalid OTP format (redacted)");
      setState(DeviceState::IDLE_LOCKED, "otp_invalid_format");
      return;
    }
    if (!mqtt.connected() || !syncCompleted) {
      Diagnostics::warn("otp", "cannot verify: offline or not synced");
      setState(DeviceState::OFFLINE_LOCKED, "offline_no_verify");
      return;
    }
    // Generate/keep transaction context is owned by backend; device sends verify request.
    // Use empty transactionId for pre-grant request.
    String payload = MessageCodec::buildOtpVerifyRequest(deviceId(), "", otp);
    // DO NOT LOG otp or payload.
    bool sent = mqtt.publish(MessageCodec::topicEvent(deviceId(), "events/otp/verify-request"), payload, false, 1);
    if (sent) {
      Diagnostics::info("otp", "verify request sent (OTP redacted)");
      setState(DeviceState::OTP_VERIFYING, "otp_submitted");
    } else {
      Diagnostics::warn("otp", "verify request publish failed");
      setState(DeviceState::RECOVERY_REQUIRED, "publish_failed");
    }
    otp = ""; // explicit wipe
    return;
  }

  if (keypad.consumeFinish()) {
    if (state == DeviceState::PACKAGE_LOADING || state == DeviceState::WAITING_DOOR_OPEN) {
      setState(DeviceState::FINISH_CHECK, "finish_key");
    } else {
      Diagnostics::info("keypad", "finish key ignored in current state");
    }
  }
}

static void handleFinishCheck() {
  if (state != DeviceState::FINISH_CHECK) return;
  const auto reading = loadCell.reading();
  if (reading.state != ScaleState::READY || !reading.stable) {
    Diagnostics::warn("finish", "scale not ready/stable");
    setState(DeviceState::PACKAGE_LOADING, "scale_not_stable");
    return;
  }
  if (reading.weightGrams < SMARTBOX_MIN_PACKAGE_WEIGHT_G) {
    Diagnostics::warn("finish", "weight below minimum");
    setState(DeviceState::PACKAGE_LOADING, "weight_too_low");
    return;
  }
  if (reading.weightGrams > SMARTBOX_SCALE_CAPACITY_G) {
    Diagnostics::warn("finish", "over capacity");
    setState(DeviceState::PACKAGE_LOADING, "over_capacity");
    return;
  }
  publishFinishRequest(reading);
}

static void updateBootStageDisplay() {
  if (!display.bootStageActive()) return;
  if (!wifi.connected()) {
    display.showBootStage(BootStage::WIFI_CONNECTING);
  } else if (!clockReady) {
    display.showBootStage(BootStage::NTP_SYNC);
  } else if (!mqtt.connected()) {
    display.showBootStage(mqtt.wsReady() ? BootStage::WSS_HANDSHAKE : BootStage::WSS_CONNECTING);
  } else {
    display.showBootStage(BootStage::MQTT_READY);
  }
}

void setup() {
  lockController.beginSafe(); // boot-safe before network
  Diagnostics::begin();
  storage.begin();
  display.begin(); // staged boot/WiFi/WSS/MQTT progress on LCD
  doorSensor.begin();
  keypad.begin();
  loadCell.begin();
  if (storage.hasCalibrationFactor()) {
    loadCell.setCalibrationFactor(storage.calibrationFactor());
  }

  display.showBootStage(BootStage::WIFI_CONNECTING);
  wifi.begin();
  mqtt.begin(onMqttMessage);

  // NTP (UTC). Required for TLS cert validation and command expiry checks.
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");

  state = DeviceState::BOOT_SAFE;
  stateEnteredMs = millis();
  setState(DeviceState::CONNECTING, "boot");
}

void loop() {
  const uint32_t now = millis();
  keypad.tick(now); // sample matrix before network/TLS work that may block
  wifi.tick(now);
  ensureClock();
  mqtt.tick(now, wifi.connected());
  updateBootStageDisplay();
  lockController.tick(now);
  doorSensor.tick(now);
  loadCell.tick(now);
  handleKeypad();
  handleFinishCheck();

  if (!wifi.connected() || !mqtt.connected()) {
    if (transactionActive() || state == DeviceState::IDLE_LOCKED || state == DeviceState::CONNECTING) {
      // Fail-secure: lock remains locked; no auto-unlock.
      lockController.lock("offline_fail_secure");
      if (state != DeviceState::BOOT_SAFE) setState(DeviceState::OFFLINE_LOCKED, "wifi_or_mqtt_down");
    }
    syncCompleted = false;
  } else if (mqtt.consumeSyncDue()) {
    publishStatus(true);
    publishHealth();
    publishDoorAndActuator();
    publishScale();
    publishSyncRequest("RECONNECT");
    Diagnostics::info("sync", "sync request sent after connect/subscribe");
    // wait for sync.response before accepting new transactions
    syncCompleted = false;
    if (state == DeviceState::OFFLINE_LOCKED || state == DeviceState::CONNECTING) {
      setState(DeviceState::RECOVERY_REQUIRED, "awaiting_sync_response");
    }
  }

  // Periodic telemetry/health
  if (mqtt.connected() && (now - lastHealthMs >= SMARTBOX_HEALTH_PUBLISH_MS)) {
    lastHealthMs = now;
    publishHealth();
    publishStatus(true);
    publishDoorAndActuator();
  }
  if (mqtt.connected() && (now - lastTelemetryMs >= SMARTBOX_TELEMETRY_PUBLISH_MS)) {
    lastTelemetryMs = now;
    publishScale();
  }

  if (state == DeviceState::OTP_VERIFYING && (now - stateEnteredMs > SMARTBOX_OTP_VERIFY_TIMEOUT_MS)) {
    Diagnostics::warn("otp", "verification timeout; leaving OTP_VERIFYING");
    setState(DeviceState::RECOVERY_REQUIRED, "verify_timeout");
  }
  if (state == DeviceState::UNLOCKING && (now - stateEnteredMs > 1000)) {
    if (lockController.isEnergized()) {
      setState(DeviceState::WAITING_DOOR_OPEN, "unlock_window");
    } else {
      setState(DeviceState::RECOVERY_REQUIRED, "unlock_not_active");
    }
  }
  if (state == DeviceState::WAITING_DOOR_OPEN && (now - stateEnteredMs > SMARTBOX_UNLOCK_WINDOW_SEC * 1000UL)) {
    // No reed sensor; do not claim closed. Require recovery/admin action.
    lockController.lock("unlock_window_timeout");
    publishDoorAndActuator();
    setState(DeviceState::RECOVERY_REQUIRED, "unlock_window_timeout_no_door_sensor");
  }
  if (state == DeviceState::COMPLETED && (now - stateEnteredMs > 5000)) {
    activeTransactionId = "";
    activeCommandId = "";
    lastFinishRequestId = "";
    syncCompleted = mqtt.connected();
    setState(DeviceState::IDLE_LOCKED, "ready_next");
  }

  delay(10);
}
