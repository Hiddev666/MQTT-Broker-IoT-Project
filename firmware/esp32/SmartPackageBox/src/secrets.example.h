#pragma once

// Local-only firmware secrets template.
// Copy to src/secrets.h (gitignored) and fill from the homelab .env / your Wi-Fi,
// or supply these as Arduino CLI build defines (-D...).
// Never commit real credentials.

#define SMARTBOX_WIFI_SSID "CHANGE_ME"
#define SMARTBOX_WIFI_PASSWORD "CHANGE_ME"

// Use the device account (MQTT_DEVICE_USERNAME / MQTT_DEVICE_PASSWORD), NOT smartbox-backend.
#define SMARTBOX_MQTT_USERNAME "spb-001"
#define SMARTBOX_MQTT_PASSWORD "CHANGE_ME"
