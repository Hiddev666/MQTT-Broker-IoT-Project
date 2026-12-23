#include "wifi_manager.h"
#include "diagnostics.h"

void WifiManager::begin() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(false);
  nextRetryMs_ = 0;
  backoffMs_ = SMARTBOX_WIFI_RECONNECT_MIN_MS;
  connecting_ = false;
}

void WifiManager::startConnect(uint32_t nowMs) {
  Diagnostics::info("wifi", "connecting to configured SSID");
  WiFi.disconnect(false, false);
  WiFi.begin(SMARTBOX_WIFI_SSID, SMARTBOX_WIFI_PASSWORD);
  connecting_ = true;
  nextRetryMs_ = nowMs + backoffMs_;
  backoffMs_ = min<uint32_t>(backoffMs_ * 2, SMARTBOX_WIFI_RECONNECT_MAX_MS);
}

void WifiManager::tick(uint32_t nowMs) {
  if (WiFi.status() == WL_CONNECTED) {
    if (connecting_) {
      Diagnostics::info("wifi", "connected");
    }
    connecting_ = false;
    backoffMs_ = SMARTBOX_WIFI_RECONNECT_MIN_MS;
    return;
  }
  if (nowMs >= nextRetryMs_) {
    startConnect(nowMs);
  }
}

bool WifiManager::connected() const { return WiFi.status() == WL_CONNECTED; }
String WifiManager::ip() const { return WiFi.localIP().toString(); }
int WifiManager::rssi() const { return WiFi.RSSI(); }
