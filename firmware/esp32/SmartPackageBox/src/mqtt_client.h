#pragma once
#include <Arduino.h>
#include <PubSubClient.h>
#include "config.h"
#include "websocket_mqtt_client.h"
#include "app_state.h"

class MqttClient {
 public:
  using MessageHandler = void (*)(const String& topic, const String& payload);

  void begin(MessageHandler handler);
  void setClockReady(bool ready);
  void tick(uint32_t nowMs, bool wifiConnected);
  bool publish(const String& topic, const String& payload, bool retained=false, uint8_t qos=1);
  bool connected() const;
  ConnectionStage stage() const { return stage_; }
  bool wsReady() const { return ws_.wsConnected(); }
  const String& lastError() const { return ws_.lastError(); }
  bool consumeSyncDue();

 private:
  void ensureConnected(uint32_t nowMs);
  void onConnected();
  static void callbackThunk(char* topic, uint8_t* payload, unsigned int length);

  WebSocketMqttClient ws_;
  PubSubClient mqtt_{ws_};
  static MqttClient* instance_;
  MessageHandler handler_ = nullptr;
  ConnectionStage stage_ = ConnectionStage::OFFLINE;
  bool clockReady_ = false;
  bool syncDue_ = false;
  uint32_t nextRetryMs_ = 0;
  uint32_t backoffMs_ = SMARTBOX_MQTT_RECONNECT_MIN_MS;
  bool lwtPublishedOffline_ = false;
};
