#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include "config.h"

class WifiManager {
 public:
  void begin();
  void tick(uint32_t nowMs);
  bool connected() const;
  String ip() const;
  int rssi() const;

 private:
  void startConnect(uint32_t nowMs);
  uint32_t nextRetryMs_ = 0;
  uint32_t backoffMs_ = SMARTBOX_WIFI_RECONNECT_MIN_MS;
  bool connecting_ = false;
};
