#pragma once

// Smart Package Box - firmware config (Phase 2 foundation)
// Copy values via build flags/local config for real devices. No secrets in git.

#define SMARTBOX_FIRMWARE_VERSION "0.4.0-phase4"

// Wi-Fi (provisioning/NVS should override in production)
#ifndef SMARTBOX_WIFI_SSID
#define SMARTBOX_WIFI_SSID "CHANGE_ME"
#endif
#ifndef SMARTBOX_WIFI_PASSWORD
#define SMARTBOX_WIFI_PASSWORD "CHANGE_ME"
#endif

// MQTT over secure WebSocket (public endpoint)
#ifndef SMARTBOX_MQTT_HOST
#define SMARTBOX_MQTT_HOST "mqtt.wahidaziz.space"
#endif
#ifndef SMARTBOX_MQTT_PORT
#define SMARTBOX_MQTT_PORT 443
#endif
#ifndef SMARTBOX_MQTT_WS_PATH
#define SMARTBOX_MQTT_WS_PATH "/"
#endif
#ifndef SMARTBOX_MQTT_USE_TLS
#define SMARTBOX_MQTT_USE_TLS 1
#endif
#ifndef SMARTBOX_MQTT_TLS_VERIFY
#define SMARTBOX_MQTT_TLS_VERIFY 1
#endif

// Device identity / credentials (provision to NVS; never commit real values)
#ifndef SMARTBOX_DEVICE_ID
#define SMARTBOX_DEVICE_ID "spb-001"
#endif
#ifndef SMARTBOX_MQTT_USERNAME
#define SMARTBOX_MQTT_USERNAME "spb-001"
#endif
#ifndef SMARTBOX_MQTT_PASSWORD
#define SMARTBOX_MQTT_PASSWORD "CHANGE_ME"
#endif

// Timing
#define SMARTBOX_MQTT_KEEPALIVE_SECONDS 30
#define SMARTBOX_WIFI_RECONNECT_MIN_MS 1000
#define SMARTBOX_WIFI_RECONNECT_MAX_MS 30000
#define SMARTBOX_MQTT_RECONNECT_MIN_MS 1000
#define SMARTBOX_MQTT_RECONNECT_MAX_MS 60000
#define SMARTBOX_HEALTH_PUBLISH_MS 15000
#define SMARTBOX_TELEMETRY_PUBLISH_MS 3000
#define SMARTBOX_OTP_IDLE_CLEAR_MS 15000
#define SMARTBOX_COMMAND_DEDUP_CACHE_SIZE 16

// Door / actuator (Q15=C: no reed switch, inferred actuator state only)
#define SMARTBOX_DOOR_STATE_SOURCE_UNKNOWN 1
#define SMARTBOX_DOOR_DEBOUNCE_MS 75
#define SMARTBOX_UNLOCK_WINDOW_SEC 20
#define SMARTBOX_LOCK_PULSE_MS 300
#define SMARTBOX_SOLENOID_MAX_ENERGIZED_MS 25000

// Keypad / UX
#define SMARTBOX_FINISH_KEY 'A'
#define SMARTBOX_OTP_LENGTH 6

// Scale (20 kg load cell)
#define SMARTBOX_SCALE_CAPACITY_G 20000
#define SMARTBOX_MIN_PACKAGE_WEIGHT_G 20
#define SMARTBOX_WEIGHT_STABLE_MS 2000
#define SMARTBOX_WEIGHT_STABLE_DELTA_G 5
#define SMARTBOX_HX711_CALIBRATION_FACTOR 101.785f

// Hardware pins (ESP32 WROOM-32, verify against actual wiring before flash)
#define SMARTBOX_PIN_RELAY 26
#define SMARTBOX_PIN_HX711_DT 4
#define SMARTBOX_PIN_HX711_SCK 5
#define SMARTBOX_PIN_I2C_SDA 21
#define SMARTBOX_PIN_I2C_SCL 22
#define SMARTBOX_LCD_I2C_ADDR 0x27
#define SMARTBOX_LCD_COLS 16
#define SMARTBOX_LCD_ROWS 2

// Keypad 4x4
#define SMARTBOX_KEYPAD_ROWS 4
#define SMARTBOX_KEYPAD_COLS 4

// Relay polarity (configurable; Q2)
#ifndef SMARTBOX_RELAY_ACTIVE_LOW
#define SMARTBOX_RELAY_ACTIVE_LOW 1
#endif

// Safety gates
// Physical actuation is allowed only when waiver is accepted, flyback protection is installed,
// and the build explicitly enables the physical unlock flow.
#ifndef SMARTBOX_Q15_RISK_ACCEPTED
#define SMARTBOX_Q15_RISK_ACCEPTED 0
#endif
#ifndef SMARTBOX_FLYBACK_INSTALLED
#define SMARTBOX_FLYBACK_INSTALLED 0
#endif
#ifndef SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW
#define SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW 0
#endif

// TLS root CA (replace with the CA that signs mqtt.wahidaziz.space).
// Example: ISRG Root X1 for Let's Encrypt. Keep verification enabled.
// Provision the real PEM before field deployment.
static const char SMARTBOX_ROOT_CA_PEM[] PROGMEM = R"PEM(
-----BEGIN CERTIFICATE-----
REPLACE_WITH_REAL_ROOT_CA_PEM
-----END CERTIFICATE-----
)PEM";
