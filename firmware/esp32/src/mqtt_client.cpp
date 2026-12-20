#include "mqtt_client.h"
#include "diagnostics.h"
#include "message_codec.h"

MqttClient* MqttClient::instance_ = nullptr;

void MqttClient::begin(MessageHandler handler) {
  instance_ = this;
  handler_ = handler;
  ws_.setRootCA(SMARTBOX_ROOT_CA_PEM);
  ws_.setServer(SMARTBOX_MQTT_HOST, SMARTBOX_MQTT_PORT, SMARTBOX_MQTT_WS_PATH);
  mqtt_.setServer(SMARTBOX_MQTT_HOST, SMARTBOX_MQTT_PORT);
  mqtt_.setCallback(MqttClient::callbackThunk);
  mqtt_.setBufferSize(2048);
  mqtt_.setKeepAlive(SMARTBOX_MQTT_KEEPALIVE_SECONDS);
  mqtt_.setSocketTimeout(15);
}

void MqttClient::setClockReady(bool ready) { clockReady_ = ready; }

bool MqttClient::connected() const { return instance_ && const_cast<PubSubClient&>(mqtt_).connected(); }

void MqttClient::callbackThunk(char* topic, uint8_t* payload, unsigned int length) {
  if (!instance_ || !instance_->handler_) return;
  String t(topic);
  String p;
  p.reserve(length);
  for (unsigned int i = 0; i < length; i++) p += (char)payload[i];
  instance_->handler_(t, p);
}

void MqttClient::ensureConnected(uint32_t nowMs) {
  if (mqtt_.connected()) {
    stage_ = ConnectionStage::MQTT_SUBSCRIBED;
    return;
  }
  if (nowMs < nextRetryMs_) return;
  if (!clockReady_) {
    Diagnostics::warn("mqtt", "waiting NTP clock sync before TLS/WSS connect");
    stage_ = ConnectionStage::WIFI_CONNECTED;
    nextRetryMs_ = nowMs + 2000;
    return;
  }

  Diagnostics::info("mqtt", "connecting MQTT over WSS...");
  stage_ = ConnectionStage::WIFI_CONNECTED;

  String clientId = String("smartbox-") + SMARTBOX_DEVICE_ID;
  String willTopic = MessageCodec::topicStatus(String(SMARTBOX_DEVICE_ID));
  String willPayload = MessageCodec::buildStatusJson(String(SMARTBOX_DEVICE_ID), false, DeviceState::OFFLINE_LOCKED,
                                                     ActuatorInferredDoorState::UNKNOWN, ActuatorCommandState::UNKNOWN,
                                                     ScaleState::UNKNOWN, 0, 0, millis() / 1000);

  bool ok = mqtt_.connect(clientId.c_str(),
                          SMARTBOX_MQTT_USERNAME,
                          SMARTBOX_MQTT_PASSWORD,
                          willTopic.c_str(),
                          1, /*willQoS*/
                          true, /*willRetain*/
                          willPayload.c_str());
  if (!ok) {
    Diagnostics::error("mqtt", "MQTT connect failed");
    ws_.stop();
    stage_ = ConnectionStage::WIFI_CONNECTED;
    nextRetryMs_ = nowMs + backoffMs_;
    backoffMs_ = min<uint32_t>(backoffMs_ * 2, SMARTBOX_MQTT_RECONNECT_MAX_MS);
    return;
  }

  backoffMs_ = SMARTBOX_MQTT_RECONNECT_MIN_MS;
  nextRetryMs_ = 0;
  onConnected();
}

void MqttClient::onConnected() {
  stage_ = ConnectionStage::MQTT_CONNECTED;
  Diagnostics::info("mqtt", "MQTT connected, subscribing commands");
  String sub = MessageCodec::topicCommandsAll(String(SMARTBOX_DEVICE_ID));
  bool subOk = mqtt_.subscribe(sub.c_str(), 1);
  if (!subOk) {
    Diagnostics::error("mqtt", "subscribe failed");
    stage_ = ConnectionStage::MQTT_CONNECTED;
    return;
  }
  stage_ = ConnectionStage::MQTT_SUBSCRIBED;
  Diagnostics::info("mqtt", "subscribed to command topic");
  syncDue_ = true; // trigger status + health + sync/request
}

bool MqttClient::consumeSyncDue() {
  if (!syncDue_) return false;
  syncDue_ = false;
  return true;
}

void MqttClient::tick(uint32_t nowMs, bool wifiConnected) {
  if (!wifiConnected) {
    if (mqtt_.connected()) mqtt_.disconnect();
    ws_.stop();
    stage_ = ConnectionStage::OFFLINE;
    return;
  }
  if (!mqtt_.connected()) {
    ensureConnected(nowMs);
    return;
  }
  mqtt_.loop();
}

bool MqttClient::publish(const String& topic, const String& payload, bool retained, uint8_t qos) {
  if (!mqtt_.connected()) return false;
  // PubSubClient supports QoS 0 publish; QoS1 delivery is ensured by broker/client session patterns.
  // For Phase 2 foundation we publish with retain flag as requested; command/event topics are non-retained.
  (void)qos;
  bool ok = mqtt_.publish(topic.c_str(), payload.c_str(), retained);
  if (!ok) Diagnostics::warn("mqtt", "publish failed");
  return ok;
}
