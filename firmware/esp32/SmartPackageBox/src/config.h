#pragma once

// Smart Package Box - firmware config (Phase 2 foundation)
// Public broker: wss://mqtt.wahidaziz.space:443/ (Cloudflare Tunnel -> local Mosquitto WS 9001).
// Secrets are supplied via local gitignored src/secrets.h or build defines; never commit real values.

#if __has_include("secrets.h")
#include "secrets.h"
#endif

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

// Device identity / credentials (device user from broker MQTT_DEVICE_USERNAME/PASSWORD;
// never use smartbox-backend on the device and never commit real values)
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
#define SMARTBOX_OTP_VERIFY_TIMEOUT_MS 30000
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
#define SMARTBOX_HX711_CALIBRATION_FACTOR 100.085f

// Hardware pins (ESP32 WROOM-32, verify against actual wiring before flash)
#ifndef SMARTBOX_PIN_RELAY
#define SMARTBOX_PIN_RELAY 17
#endif
#define SMARTBOX_PIN_HX711_DT 19
#define SMARTBOX_PIN_HX711_SCK 18
#define SMARTBOX_PIN_I2C_SDA 21
#define SMARTBOX_PIN_I2C_SCL 22
#define SMARTBOX_LCD_I2C_ADDR 0x27
#define SMARTBOX_LCD_COLS 16
#define SMARTBOX_LCD_ROWS 2

// Keypad 4x4 (pin order MUST match docs/hardware-wiring.md and the validated bench sketch)
#define SMARTBOX_KEYPAD_ROWS 4
#define SMARTBOX_KEYPAD_COLS 4
#ifndef SMARTBOX_KEYPAD_ROW_PINS
#define SMARTBOX_KEYPAD_ROW_PINS {13, 12, 14, 27}
#endif
#ifndef SMARTBOX_KEYPAD_COL_PINS
#define SMARTBOX_KEYPAD_COL_PINS {26, 25, 33, 32}
#endif
#define SMARTBOX_KEYPAD_DEBOUNCE_MS 20
#define SMARTBOX_KEYPAD_SCAN_SETTLE_US 500

// Relay polarity (configurable; Q2)
#ifndef SMARTBOX_RELAY_ACTIVE_LOW
#define SMARTBOX_RELAY_ACTIVE_LOW 1
#endif

// Safety gates
// Physical actuation is allowed only when waiver is accepted, flyback protection is installed,
// and the build explicitly enables the physical unlock flow.
// Owner-authorized Phase 4 build: Q15=C waiver signed 2026-12-20
// (docs/planning/04-risk-acceptance-door-state.md) and flyback/TVS installed.
// Keep overridable via build defines (-D...=0) for bench/mock-only builds.
#ifndef SMARTBOX_Q15_RISK_ACCEPTED
#define SMARTBOX_Q15_RISK_ACCEPTED 1
#endif
#ifndef SMARTBOX_FLYBACK_INSTALLED
#define SMARTBOX_FLYBACK_INSTALLED 1
#endif
#ifndef SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW
#define SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW 1
#endif
// Component-testing actuator control (dashboard menu). Enable only when relay/solenoid
// wiring and flyback/TVS protection are installed. This is independent from the
// transactional OTP/unlock flow gates.
#ifndef SMARTBOX_ALLOW_ACTUATOR_TEST_PHYSICAL
#define SMARTBOX_ALLOW_ACTUATOR_TEST_PHYSICAL 1
#endif

// TLS root CA for mqtt.wahidaziz.space (Let's Encrypt: YE1 -> Root YE -> ISRG Root X2 -> ISRG Root X1).
// ISRG Root X1 verified against the live chain; keep TLS verification enabled.
static const char SMARTBOX_ROOT_CA_PEM[] PROGMEM = R"PEM(
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+
0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U
A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH
B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC
B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv
KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn
OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn
jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw
qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI
rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV
HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ
3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK
NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5
ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur
TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC
jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc
oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq
4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d
emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
)PEM";
