#include "websocket_mqtt_client.h"
#include "diagnostics.h"
#include <base64.h>
#include <WiFi.h>

WebSocketMqttClient::WebSocketMqttClient() {}

void WebSocketMqttClient::setRootCA(const char* caPem) {
#if SMARTBOX_MQTT_TLS_VERIFY
  tls_.setCACert(caPem);
#else
  #error "SMARTBOX_MQTT_TLS_VERIFY must remain enabled; insecure TLS is forbidden"
#endif
}

void WebSocketMqttClient::setServer(const char* host, uint16_t port, const char* path) {
  host_ = host;
  port_ = port;
  path_ = path;
}

int WebSocketMqttClient::connect(IPAddress, uint16_t) { return 0; }

int WebSocketMqttClient::connect(const char* host, uint16_t port) {
  host_ = host;
  port_ = port;
  wsConnected_ = false;
  bufHead_ = bufTail_ = 0;
  lastError_ = "";

  Diagnostics::info("ws", "TLS connect start");
  if (!tls_.connect(host_.c_str(), port_)) {
    lastError_ = "tls_connect_failed";
    Diagnostics::error("ws", "TLS connect failed (verify CA/NTP/host)");
    return 0;
  }
  Diagnostics::info("ws", "TLS connected, starting WS handshake");
  if (!performHandshake()) {
    tls_.stop();
    return 0;
  }
  wsConnected_ = true;
  Diagnostics::info("ws", "WebSocket upgrade OK");
  return 1;
}

static String randomWebSocketKey() {
  uint8_t raw[16];
  for (int i = 0; i < 16; i++) raw[i] = (uint8_t)esp_random();
  return base64::encode(raw, 16);
}

bool WebSocketMqttClient::performHandshake() {
  String key = randomWebSocketKey();
  String req;
  req.reserve(256);
  req += "GET " + path_ + " HTTP/1.1\r\n";
  req += "Host: " + host_ + "\r\n";
  req += "Upgrade: websocket\r\n";
  req += "Connection: Upgrade\r\n";
  req += "Sec-WebSocket-Key: " + key + "\r\n";
  req += "Sec-WebSocket-Version: 13\r\n";
  req += "Sec-WebSocket-Protocol: mqtt\r\n";
  req += "User-Agent: smartbox-esp32/" SMARTBOX_FIRMWARE_VERSION "\r\n";
  req += "\r\n";
  tls_.print(req);

  uint32_t start = millis();
  String statusLine;
  bool saw101 = false;
  bool headersDone = false;
  String line;
  while (millis() - start < 8000) {
    if (!tls_.connected()) { lastError_ = "handshake_disconnect"; return false; }
    while (tls_.available()) {
      char c = (char)tls_.read();
      if (c == '\r') continue;
      if (c == '\n') {
        if (line.length() == 0) { headersDone = true; break; }
        if (statusLine.length() == 0) statusLine = line;
        if (line.startsWith("HTTP/1.1 101")) saw101 = true;
        line = "";
      } else {
        line += c;
        if (line.length() > 200) line.remove(0, line.length() - 200);
      }
    }
    if (headersDone) break;
    delay(5);
  }
  if (!headersDone || !saw101) {
    lastError_ = "handshake_failed";
    Diagnostics::error("ws", "WebSocket handshake failed (expected 101)");
    if (statusLine.length()) Diagnostics::warn("ws", statusLine.c_str());
    return false;
  }
  return true;
}

size_t WebSocketMqttClient::write(uint8_t b) { return write(&b, 1); }

size_t WebSocketMqttClient::write(const uint8_t* buf, size_t size) {
  if (!wsConnected_) return 0;
  // MQTT over WebSocket uses binary frames (opcode 0x2)
  return sendFrame(buf, size, 0x2) ? size : 0;
}

bool WebSocketMqttClient::sendFrame(const uint8_t* payload, size_t len, uint8_t opcode) {
  if (!tls_.connected()) return false;
  uint8_t header[14];
  size_t h = 0;
  header[h++] = 0x80 | (opcode & 0x0F); // FIN + opcode
  // client-to-server must be masked
  if (len < 126) {
    header[h++] = 0x80 | (uint8_t)len;
  } else if (len < 65536) {
    header[h++] = 0x80 | 126;
    header[h++] = (len >> 8) & 0xFF;
    header[h++] = len & 0xFF;
  } else {
    header[h++] = 0x80 | 127;
    for (int i = 7; i >= 0; i--) header[h++] = (len >> (8 * i)) & 0xFF;
  }
  uint8_t mask[4];
  for (int i = 0; i < 4; i++) mask[i] = (uint8_t)esp_random();
  memcpy(header + h, mask, 4); h += 4;
  if (tls_.write(header, h) != h) return false;

  // mask payload in chunks
  const size_t CHUNK = 256;
  uint8_t tmp[CHUNK];
  size_t sent = 0;
  while (sent < len) {
    size_t n = min(CHUNK, len - sent);
    for (size_t i = 0; i < n; i++) tmp[i] = payload[sent + i] ^ mask[(sent + i) % 4];
    if (tls_.write(tmp, n) != n) return false;
    sent += n;
  }
  return true;
}

int WebSocketMqttClient::readTcp(uint8_t* b, size_t len) {
  size_t got = 0;
  uint32_t start = millis();
  while (got < len && millis() - start < 2000) {
    if (!tls_.connected()) break;
    int avail = tls_.available();
    if (avail > 0) {
      int r = tls_.read(b + got, len - got);
      if (r > 0) { got += (size_t)r; continue; }
    }
    delay(1);
  }
  return (int)got;
}

bool WebSocketMqttClient::readWsFrame() {
  if (!tls_.connected()) { wsConnected_ = false; return false; }
  if (!tls_.available()) return false;

  uint8_t hdr[2];
  if (readTcp(hdr, 2) != 2) return false;
  uint8_t opcode = hdr[0] & 0x0F;
  bool masked = (hdr[1] & 0x80) != 0;
  uint64_t len = hdr[1] & 0x7F;
  if (len == 126) {
    uint8_t ext[2]; if (readTcp(ext, 2) != 2) return false;
    len = ((uint64_t)ext[0] << 8) | ext[1];
  } else if (len == 127) {
    uint8_t ext[8]; if (readTcp(ext, 8) != 8) return false;
    len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | ext[i];
  }
  uint8_t mask[4] = {0,0,0,0};
  if (masked) { if (readTcp(mask, 4) != 4) return false; }

  if (opcode == 0x8) { // close
    wsConnected_ = false;
    tls_.stop();
    return false;
  }
  if (opcode == 0x9) { // ping -> pong
    // read payload then respond pong
    uint8_t tmp[128];
    uint64_t remaining = len;
    while (remaining > 0) { size_t n = (size_t)min<uint64_t>(remaining, sizeof(tmp)); if (readTcp(tmp, n) != (int)n) return false; remaining -= n; }
    uint8_t pong = 0;
    sendFrame(&pong, 0, 0xA);
    return false;
  }
  if (opcode != 0x2 && opcode != 0x0) {
    // skip non-binary
    uint8_t tmp[128]; uint64_t remaining = len;
    while (remaining > 0) { size_t n = (size_t)min<uint64_t>(remaining, sizeof(tmp)); if (readTcp(tmp, n) != (int)n) return false; remaining -= n; }
    return false;
  }

  // binary payload -> push to ring buffer
  for (uint64_t i = 0; i < len; i++) {
    uint8_t b;
    if (readTcp(&b, 1) != 1) return false;
    if (masked) b ^= mask[i % 4];
    size_t next = (bufHead_ + 1) % BUF_SIZE;
    if (next == bufTail_) {
      // overflow: drop oldest byte
      bufTail_ = (bufTail_ + 1) % BUF_SIZE;
    }
    buf_[bufHead_] = b;
    bufHead_ = next;
  }
  return true;
}

int WebSocketMqttClient::available() {
  if (bufHead_ != bufTail_) return (int)((BUF_SIZE + bufHead_ - bufTail_) % BUF_SIZE);
  if (tls_.connected() && tls_.available()) {
    readWsFrame();
  }
  return (int)((BUF_SIZE + bufHead_ - bufTail_) % BUF_SIZE);
}

int WebSocketMqttClient::read() {
  uint8_t b;
  int n = read(&b, 1);
  return n == 1 ? b : -1;
}

int WebSocketMqttClient::read(uint8_t* out, size_t size) {
  if (available() <= 0) return 0;
  size_t count = 0;
  while (count < size && bufTail_ != bufHead_) {
    out[count++] = buf_[bufTail_];
    bufTail_ = (bufTail_ + 1) % BUF_SIZE;
  }
  return (int)count;
}

int WebSocketMqttClient::peek() {
  if (available() <= 0) return -1;
  return buf_[bufTail_];
}

void WebSocketMqttClient::flush() { /* no-op */ }

void WebSocketMqttClient::stop() {
  wsConnected_ = false;
  bufHead_ = bufTail_ = 0;
  if (tls_.connected()) {
    uint8_t closePayload[2] = {0x03, 0xE8};
    sendFrame(closePayload, 2, 0x8);
  }
  tls_.stop();
}

uint8_t WebSocketMqttClient::connected() {
  if (!wsConnected_) return 0;
  if (!tls_.connected()) { wsConnected_ = false; return 0; }
  return 1;
}
