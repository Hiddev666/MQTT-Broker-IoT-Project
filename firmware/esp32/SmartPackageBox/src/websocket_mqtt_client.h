#pragma once
#include <Arduino.h>
#include <WiFiClientSecure.h>
#include "config.h"

// Minimal WebSocket client that exposes Arduino Client interface for MQTT payloads.
// Supports MQTT over WebSocket (binary frames) after HTTP upgrade.
// NOTE: Phase 2 spike required on real device/network.
class WebSocketMqttClient : public Client {
 public:
  WebSocketMqttClient();
  void setInsecureForbidden() { /* intentionally no-op; insecure mode is not supported */ }
  void setRootCA(const char* caPem);
  void setServer(const char* host, uint16_t port, const char* path);

  int connect(IPAddress ip, uint16_t port) override;
  int connect(const char* host, uint16_t port) override;
  size_t write(uint8_t b) override;
  size_t write(const uint8_t* buf, size_t size) override;
  int available() override;
  int read() override;
  int read(uint8_t* buf, size_t size) override;
  int peek() override;
  void flush() override;
  void stop() override;
  uint8_t connected() override;
  operator bool() override { return connected(); }

  bool wsConnected() const { return wsConnected_; }
  const String& lastError() const { return lastError_; }

 private:
  bool performHandshake();
  bool readWsFrame();
  int readTcp(uint8_t* buf, size_t len);
  bool sendFrame(const uint8_t* payload, size_t len, uint8_t opcode);

  WiFiClientSecure tls_;
  String host_;
  String path_;
  uint16_t port_ = 443;
  bool wsConnected_ = false;
  String lastError_;

  // inbound decoded payload buffer
  static const size_t BUF_SIZE = 2048;
  uint8_t buf_[BUF_SIZE];
  size_t bufHead_ = 0;
  size_t bufTail_ = 0;
};
