#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include "app_state.h"
#include "config.h"

struct ParsedCommand {
  bool valid = false;
  bool accepted = false;
  String type;
  String commandId;
  String transactionId;
  String expiresAt;
  String action;
  String requestId;
  float calibrationFactor = NAN;
  String rawReason;
};

class MessageCodec {
 public:
  static String topicStatus(const String& deviceId);
  static String topicCommandsAll(const String& deviceId);
  static String topicEvent(const String& deviceId, const char* suffix);

  static String buildEnvelopeHeaderJson(const String& deviceId, const String& transactionId,
                                        const String& type, const char* dataJson);
  static String buildStatusJson(const String& deviceId, bool online, DeviceState state,
                                ActuatorInferredDoorState inferred, ActuatorCommandState actuator,
                                ScaleState scale, int32_t weightGrams, int rssi, uint32_t uptimeSec);

  static String buildHealthEvent(const String& deviceId, const String& transactionId, DeviceState state, int rssi, uint32_t uptimeSec);
  static String buildOtpVerifyRequest(const String& deviceId, const String& transactionId, const String& otpCode);
  static String buildAccessAck(const String& deviceId, const String& transactionId, const String& commandId, bool accepted, DeviceState state, const char* reason);
  static String buildDoorStateEvent(const String& deviceId, const String& transactionId);
  static String buildActuatorInferredEvent(const String& deviceId, const String& transactionId, ActuatorInferredDoorState inferred, ActuatorCommandState actuator);
  static String buildScaleReadingEvent(const String& deviceId, const String& transactionId, const ScaleReading& reading);
  static String buildFinishRequestEvent(const String& deviceId, const String& transactionId, const String& requestId, const ScaleReading& reading, ActuatorInferredDoorState inferred);
  static String buildDeliveryCompletedEvent(const String& deviceId, const String& transactionId, const String& requestId, int32_t weightGrams);
  static String buildSyncRequestEvent(const String& deviceId, const char* reason);
  static String buildCalibrationResultEvent(const String& deviceId, const String& transactionId, const String& requestId, const char* status, const ScaleReading& reading, float calibrationFactor, const char* message);

  static ParsedCommand parseCommand(const String& payload);
  static bool isExpired(const String& isoUtc, uint32_t nowEpochSec);
  static String newMessageId();
  static String nowIsoUtc();
  static void setNowEpochSec(uint32_t epochSec);
  static uint32_t nowEpochSec();

 private:
  static uint32_t nowEpochSec_;
};
