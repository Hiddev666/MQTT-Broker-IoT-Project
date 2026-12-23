#include "message_codec.h"
#include "diagnostics.h"
#include <WiFi.h>
#include <time.h>

uint32_t MessageCodec::nowEpochSec_ = 0;

void MessageCodec::setNowEpochSec(uint32_t epochSec) { nowEpochSec_ = epochSec; }
uint32_t MessageCodec::nowEpochSec() {
  time_t t = time(nullptr);
  if (t > 1700000000) return (uint32_t)t;
  if (nowEpochSec_ > 0) return nowEpochSec_ + (millis() / 1000);
  return 0;
}

static String pad2(int v) { char b[4]; snprintf(b, sizeof(b), "%02d", v); return String(b); }
static String pad3(int v) { char b[6]; snprintf(b, sizeof(b), "%03d", v); return String(b); }

String MessageCodec::nowIsoUtc() {
  uint32_t epoch = nowEpochSec();
  if (epoch == 0) return String("1970-01-01T00:00:00.000Z");
  time_t t = (time_t)epoch;
  struct tm tm;
  gmtime_r(&t, &tm);
  char b[32];
  snprintf(b, sizeof(b), "%04d-%02d-%02dT%02d:%02d:%02d.000Z",
           tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday,
           tm.tm_hour, tm.tm_min, tm.tm_sec);
  return String(b);
}

String MessageCodec::newMessageId() {
  // UUID v4-like (random). Sufficient for device-side message IDs.
  uint32_t a = esp_random();
  uint32_t b = esp_random();
  uint32_t c = esp_random();
  uint32_t d = esp_random();
  char buf[40];
  snprintf(buf, sizeof(buf), "%08lx-%04lx-4%03lx-%04lx-%04lx%08lx",
           (unsigned long)a,
           (unsigned long)(b >> 16),
           (unsigned long)(b & 0x0FFF),
           (unsigned long)(0x8000 | (c & 0x3FFF)),
           (unsigned long)(c >> 16),
           (unsigned long)d);
  return String(buf);
}

String MessageCodec::topicStatus(const String& deviceId) {
  return String("smartbox/v1/") + deviceId + "/status";
}
String MessageCodec::topicCommandsAll(const String& deviceId) {
  return String("smartbox/v1/") + deviceId + "/commands/#";
}
String MessageCodec::topicEvent(const String& deviceId, const char* suffix) {
  return String("smartbox/v1/") + deviceId + "/" + suffix;
}

String MessageCodec::buildEnvelopeHeaderJson(const String& deviceId, const String& transactionId,
                                             const String& type, const char* dataJson) {
  String out;
  out.reserve(256 + strlen(dataJson));
  out += "{";
  out += "\"schemaVersion\":1,";
  out += "\"messageId\":\"" + newMessageId() + "\",";
  out += "\"deviceId\":\"" + deviceId + "\",";
  out += "\"transactionId\":";
  if (transactionId.length() > 0) out += "\"" + transactionId + "\""; else out += "null";
  out += ",";
  out += "\"sentAt\":\"" + nowIsoUtc() + "\",";
  out += "\"type\":\"" + type + "\",";
  out += "\"data\":" + String(dataJson);
  out += "}";
  return out;
}

String MessageCodec::buildStatusJson(const String& deviceId, bool online, DeviceState state,
                                     ActuatorInferredDoorState inferred, ActuatorCommandState actuator,
                                     ScaleState scale, int32_t weightGrams, int rssi, uint32_t uptimeSec) {
  char data[320];
  snprintf(data, sizeof(data),
    "{\"online\":%s,\"deviceState\":\"%s\",\"doorState\":\"UNKNOWN\",\"actuatorInferredDoorState\":\"%s\",\"lockActuatorState\":\"%s\",\"lockVerified\":false,\"scaleState\":\"%s\",\"weightGrams\":%ld,\"rssiDbm\":%d,\"uptimeSeconds\":%lu,\"firmwareVersion\":\"%s\",\"q15Mode\":\"SOLENOID_INFERRED\"}",
    online ? "true" : "false",
    deviceStateToStr(state),
    actuatorInferredToStr(inferred),
    actuatorCommandToStr(actuator),
    scaleStateToStr(scale),
    (long)weightGrams,
    rssi,
    (unsigned long)uptimeSec,
    SMARTBOX_FIRMWARE_VERSION);
  return buildEnvelopeHeaderJson(deviceId, "", "device.status", data);
}

String MessageCodec::buildHealthEvent(const String& deviceId, const String& transactionId, DeviceState state, int rssi, uint32_t uptimeSec) {
  char data[256];
  snprintf(data, sizeof(data),
    "{\"connection\":\"online\",\"deviceState\":\"%s\",\"uptimeSeconds\":%lu,\"rssiDbm\":%d,\"firmwareVersion\":\"%s\"}",
    deviceStateToStr(state), (unsigned long)uptimeSec, rssi, SMARTBOX_FIRMWARE_VERSION);
  return buildEnvelopeHeaderJson(deviceId, transactionId, "device.health", data);
}

String MessageCodec::buildOtpVerifyRequest(const String& deviceId, const String& transactionId, const String& otpCode) {
  // otpCode is included ONLY in this payload to backend; caller must not log it.
  char data[96];
  snprintf(data, sizeof(data), "{\"otpCode\":\"%s\",\"inputSource\":\"KEYPAD\"}", otpCode.c_str());
  return buildEnvelopeHeaderJson(deviceId, transactionId, "otp.verify-request", data);
}

String MessageCodec::buildAccessAck(const String& deviceId, const String& transactionId, const String& commandId, bool accepted, DeviceState state, const char* reason) {
  String safeReason = reason ? String(reason) : String("");
  safeReason.replace("\"", "'");
  char data[320];
  if (safeReason.length() > 0) {
    snprintf(data, sizeof(data), "{\"commandId\":\"%s\",\"accepted\":%s,\"state\":\"%s\",\"reason\":\"%s\"}",
      commandId.c_str(), accepted ? "true" : "false", deviceStateToStr(state), safeReason.c_str());
  } else {
    snprintf(data, sizeof(data), "{\"commandId\":\"%s\",\"accepted\":%s,\"state\":\"%s\"}",
      commandId.c_str(), accepted ? "true" : "false", deviceStateToStr(state));
  }
  return buildEnvelopeHeaderJson(deviceId, transactionId, "access.ack", data);
}

String MessageCodec::buildDoorStateEvent(const String& deviceId, const String& transactionId) {
  return buildEnvelopeHeaderJson(deviceId, transactionId, "door.state",
    "{\"doorState\":\"UNKNOWN\",\"source\":\"UNKNOWN\",\"stable\":true}");
}

String MessageCodec::buildActuatorInferredEvent(const String& deviceId, const String& transactionId,
                                                ActuatorInferredDoorState inferred, ActuatorCommandState actuator) {
  char data[192];
  snprintf(data, sizeof(data),
    "{\"actuatorInferredDoorState\":\"%s\",\"lockActuatorState\":\"%s\",\"lockVerified\":false}",
    actuatorInferredToStr(inferred), actuatorCommandToStr(actuator));
  return buildEnvelopeHeaderJson(deviceId, transactionId, "actuator.inferred-state", data);
}

String MessageCodec::buildScaleReadingEvent(const String& deviceId, const String& transactionId, const ScaleReading& reading) {
  char data[192];
  snprintf(data, sizeof(data),
    "{\"scaleState\":\"%s\",\"weightGrams\":%ld,\"stable\":%s,\"rawValue\":%ld,\"capacityGrams\":%d}",
    scaleStateToStr(reading.state), (long)reading.weightGrams,
    reading.stable ? "true" : "false", (long)reading.rawValue, SMARTBOX_SCALE_CAPACITY_G);
  return buildEnvelopeHeaderJson(deviceId, transactionId, "scale.reading", data);
}

String MessageCodec::buildFinishRequestEvent(const String& deviceId, const String& transactionId, const String& requestId,
                                             const ScaleReading& reading, ActuatorInferredDoorState inferred) {
  char data[320];
  snprintf(data, sizeof(data),
    "{\"requestId\":\"%s\",\"weightGrams\":%ld,\"weightStable\":true,\"scaleState\":\"%s\",\"doorState\":\"UNKNOWN\",\"actuatorInferredDoorState\":\"%s\",\"overload\":false}",
    requestId.c_str(), (long)reading.weightGrams, scaleStateToStr(reading.state), actuatorInferredToStr(inferred));
  return buildEnvelopeHeaderJson(deviceId, transactionId, "delivery.finish-request", data);
}

String MessageCodec::buildDeliveryCompletedEvent(const String& deviceId, const String& transactionId, const String& requestId, int32_t weightGrams) {
  // Q15=C only; lockVerified remains false. This builder exists for gated/future use.
  char data[384];
  snprintf(data, sizeof(data),
    "{\"requestId\":\"%s\",\"finalWeightGrams\":%ld,\"weightStable\":true,\"doorState\":\"UNKNOWN\",\"actuatorInferredDoorState\":\"INFERRED_CLOSED\",\"lockActuatorState\":\"LOCK_COMMAND_APPLIED\",\"lockVerified\":false,\"completionSource\":\"SOLENOID_INFERRED\"}",
    requestId.c_str(), (long)weightGrams);
  return buildEnvelopeHeaderJson(deviceId, transactionId, "delivery.completed", data);
}

String MessageCodec::buildSyncRequestEvent(const String& deviceId, const char* reason) {
  char data[128];
  snprintf(data, sizeof(data), "{\"reason\":\"%s\"}", reason ? reason : "RECONNECT");
  return buildEnvelopeHeaderJson(deviceId, "", "sync.request", data);
}

String MessageCodec::buildCalibrationResultEvent(const String& deviceId, const String& transactionId, const String& requestId,
                                                 const char* status, const ScaleReading& reading, float calibrationFactor, const char* message) {
  String safeMsg = message ? String(message) : String("");
  safeMsg.replace("\"", "'");
  char data[384];
  snprintf(data, sizeof(data),
    "{\"requestId\":\"%s\",\"status\":\"%s\",\"scaleState\":\"%s\",\"calibrationFactor\":%.3f,\"message\":\"%s\"}",
    requestId.c_str(), status, scaleStateToStr(reading.state), calibrationFactor, safeMsg.c_str());
  return buildEnvelopeHeaderJson(deviceId, transactionId, "maintenance.calibration-result", data);
}



static bool parseIsoUtcToEpoch(const String& iso, uint32_t& outEpoch) {
  // expects YYYY-MM-DDTHH:MM:SS(.sss)Z
  if (iso.length() < 20) return false;
  int y=0,M=1,d=1,h=0,m=0,s=0;
  if (sscanf(iso.c_str(), "%d-%d-%dT%d:%d:%d", &y,&M,&d,&h,&m,&s) != 6) return false;
  if (y < 1970 || M < 1 || M > 12 || d < 1 || d > 31 || h > 23 || m > 59 || s > 60) return false;
  // Days-from-civil algorithm (UTC), no timezone dependency.
  int64_t yy = y;
  unsigned mm = (unsigned)M;
  unsigned dd = (unsigned)d;
  yy -= mm <= 2;
  const int era = (int)((yy >= 0 ? yy : yy - 399) / 400);
  const unsigned yoe = (unsigned)(yy - era * 400);
  const unsigned doy = (153 * (mm + (mm > 2 ? -3 : 9)) + 2) / 5 + dd - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  const int64_t days = era * 146097 + (int64_t)doe - 719468;
  const int64_t epoch = days * 86400LL + (int64_t)h * 3600LL + (int64_t)m * 60LL + (int64_t)s;
  if (epoch < 0) return false;
  outEpoch = (uint32_t)epoch;
  return true;
}

bool MessageCodec::isExpired(const String& isoUtc, uint32_t nowEpoch) {
  if (isoUtc.length() == 0) return true;
  uint32_t exp = 0;
  if (!parseIsoUtcToEpoch(isoUtc, exp)) return true; // fail-safe
  if (nowEpoch == 0) return false; // cannot evaluate without clock; caller should gate by sync
  return nowEpoch >= exp;
}

ParsedCommand MessageCodec::parseCommand(const String& payload) {
  ParsedCommand cmd;
  StaticJsonDocument<768> doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) { cmd.rawReason = "invalid_json"; return cmd; }

  const char* type = doc["type"] | "";
  const char* commandId = doc["commandId"] | "";
  const char* expiresAt = doc["expiresAt"] | "";
  const char* deviceId = doc["deviceId"] | "";
  const char* tx = doc["transactionId"] | "";
  int schemaVersion = doc["schemaVersion"] | 0;

  if (schemaVersion != 1) { cmd.rawReason = "unsupported_schema"; return cmd; }
  if (String(deviceId) != String(SMARTBOX_DEVICE_ID)) { cmd.rawReason = "device_mismatch"; return cmd; }
  if (strlen(type) == 0 || strlen(commandId) == 0 || strlen(expiresAt) == 0) { cmd.rawReason = "missing_required"; return cmd; }

  cmd.valid = true;
  cmd.type = type;
  cmd.commandId = commandId;
  cmd.expiresAt = expiresAt;
  cmd.transactionId = tx;
  cmd.action = doc["data"]["action"] | "";
  cmd.accepted = doc["data"]["accepted"] | false;
  cmd.requestId = doc["data"]["requestId"] | "";
  if (doc["data"].containsKey("calibrationFactor")) {
    cmd.calibrationFactor = doc["data"]["calibrationFactor"].as<float>();
  }
  return cmd;
}
